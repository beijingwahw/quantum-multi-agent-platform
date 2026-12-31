import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  compareCategoricalDistributions,
  compareCategoricalFixtureSuite,
  compareCategoricalSamples,
  compareCategoricalUnderRelabeling,
  compareSchedulingCompilers,
  evaluateCompilerPassContract,
  type SchedulingCompilerRun,
  type SchedulingSemanticSample,
} from '../src/index.js';

const fixture = new Map<string, SchedulingSemanticSample>([
  ['feasible', { feasible: true, objective: 4 }],
  ['overlap', { feasible: false }],
]);

const baseline: SchedulingCompilerRun = {
  strategy: 'penalty-qubo',
  targetId: 'same-coupling-and-basis',
  metrics: { qubits: 8, twoQubitGates: 30, depth: 19, routingSwaps: 4, compilationMs: 5 },
  samples: fixture,
  shots: 100,
  feasibleShots: 50,
  optimalShots: 20,
};

it('requires semantic preservation and the declared structural pass effect', () => {
  const result = evaluateCompilerPassContract(
    baseline.metrics,
    { ...baseline.metrics, twoQubitGates: 24, depth: 17 },
    { equivalent: true },
    ['twoQubitGates', 'depth'],
  );
  assert.equal(result.valid, true);
  assert.equal(result.metricDeltas.twoQubitGates, -6);
  assert.equal(result.metricDeltas.depth, -2);
});

it('quarantines semantic mismatch or missing intended pass effects', () => {
  const result = evaluateCompilerPassContract(
    baseline.metrics,
    { ...baseline.metrics, depth: baseline.metrics.depth },
    { equivalent: false },
    ['depth'],
  );
  assert.equal(result.valid, false);
  assert.deepEqual(result.reasons, ['semantic-output-mismatch', 'expected-metric-unchanged:depth']);
  assert.throws(
    () =>
      evaluateCompilerPassContract(baseline.metrics, baseline.metrics, { equivalent: true }, []),
    /at least one expected metric/,
  );
});

it('compares resource cost only after checking reported scheduling semantics', () => {
  const program: SchedulingCompilerRun = {
    ...baseline,
    strategy: 'program',
    metrics: { ...baseline.metrics, qubits: 6, depth: 20 },
  };
  const structured: SchedulingCompilerRun = {
    ...baseline,
    strategy: 'structured-constraints',
    samples: new Map([
      ['feasible', { feasible: true, objective: 4.001 }],
      ['overlap', { feasible: true, objective: 3 }],
    ]),
  };
  const findings = compareSchedulingCompilers(fixture, [baseline, program, structured], 0.0011);
  assert.equal(findings[1]?.resourceDelta?.qubits, -2);
  assert.equal(findings[1]?.resourceDelta?.depth, 1);
  assert.equal(findings[1]?.optimalRate, 0.2);
  const feasibleCi = findings[1]?.feasibleRate95Ci;
  const feasibleRate = findings[1]?.feasibleRate;
  assert.ok(feasibleCi && feasibleRate !== null && feasibleRate !== undefined);
  assert.ok(feasibleCi[0] <= feasibleRate);
  assert.ok(feasibleCi[1] >= feasibleRate);
  assert.ok(findings[1]?.optimalRate95Ci);
  assert.deepEqual(findings[2]?.mismatches, ['overlap']);
  assert.equal(findings[2]?.resourceDelta, null);
  assert.equal(findings[2]?.feasibleRate, null);
  assert.equal(findings[2]?.feasibleRate95Ci, null);
});

it('does not treat missing coverage or a broken baseline as a resource win', () => {
  const incomplete = { ...baseline, samples: new Map() };
  const program: SchedulingCompilerRun = { ...baseline, strategy: 'program' };
  const findings = compareSchedulingCompilers(fixture, [incomplete, program]);
  assert.equal(findings[0]?.validation, 'incomplete-fixture');
  assert.deepEqual(findings[0]?.missing, ['feasible', 'overlap']);
  assert.equal(findings[1]?.validation, 'matches-fixture');
  assert.equal(findings[1]?.resourceDelta, null);
});

it('returns bounded Wilson intervals for finite-shot rates', () => {
  const findings = compareSchedulingCompilers(fixture, [baseline]);
  const ci = findings[0]!.feasibleRate95Ci!;
  assert.ok(ci[0] >= 0 && ci[1] <= 1 && ci[0] <= ci[1]);
  assert.ok(ci[0] < findings[0]!.feasibleRate!);
  assert.ok(ci[1] > findings[0]!.feasibleRate!);
});

it('rejects incomparable targets and impossible measurement counts', () => {
  const program: SchedulingCompilerRun = { ...baseline, strategy: 'program' };
  assert.throws(
    () => compareSchedulingCompilers(fixture, [baseline, { ...program, targetId: 'other' }]),
    /target/,
  );
  assert.throws(
    () => compareSchedulingCompilers(fixture, [{ ...baseline, optimalShots: 51 }]),
    /shot counts/,
  );
  assert.throws(() => compareSchedulingCompilers(fixture, [baseline, baseline]), /unique/);
  assert.throws(() => compareSchedulingCompilers(new Map(), [baseline]), /nonempty/);
});

it('rejects extra semantic samples as non-equivalent evidence', () => {
  const extra = {
    ...baseline,
    strategy: 'program' as const,
    samples: new Map([...fixture, ['unseen', { feasible: true, objective: 9 }]]),
  };
  const findings = compareSchedulingCompilers(fixture, [baseline, extra]);
  assert.equal(findings[1]?.validation, 'mismatch');
  assert.deepEqual(findings[1]?.mismatches, ['unexpected:unseen']);
  assert.equal(findings[1]?.resourceDelta, null);
});

it('compares complete output distributions with total variation distance', () => {
  const comparison = compareCategoricalDistributions(
    new Map([
      ['00', 0.6],
      ['11', 0.4],
    ]),
    new Map([
      ['00', 0.55],
      ['01', 0.05],
      ['11', 0.4],
    ]),
    0.05,
  );
  assert.ok(Math.abs(comparison.totalVariation - 0.05) < 1e-12);
  assert.ok(Math.abs(comparison.maxAbsoluteDifference - 0.05) < 1e-12);
  assert.equal(comparison.equivalent, true);
});

it('rejects distributions with invalid mass instead of dropping categories', () => {
  assert.throws(
    () =>
      compareCategoricalDistributions(
        new Map([['00', 1]]),
        new Map([
          ['00', 0.8],
          ['11', 0.1],
        ]),
      ),
    /sum to one/,
  );
});

it('checks metamorphic output relabelings without hiding probability mass', () => {
  const comparison = compareCategoricalUnderRelabeling(
    new Map([
      ['00', 0.6],
      ['11', 0.4],
    ]),
    new Map([
      ['01', 0.6],
      ['10', 0.4],
    ]),
    new Map([
      ['00', '01'],
      ['11', '10'],
    ]),
    0,
  );
  assert.equal(comparison.equivalent, true);
  assert.throws(
    () =>
      compareCategoricalUnderRelabeling(
        new Map([
          ['00', 0.6],
          ['11', 0.4],
        ]),
        new Map([
          ['01', 0.6],
          ['10', 0.4],
        ]),
        new Map([['unknown', '01']]),
      ),
    /unknown outcome/,
  );
});

it('gates finite-shot distribution equivalence with a simultaneous confidence radius', () => {
  const comparison = compareCategoricalSamples(
    new Map([
      ['00', 500],
      ['11', 500],
    ]),
    new Map([
      ['00', 500],
      ['11', 500],
    ]),
    0.2,
  );
  assert.equal(comparison.referenceShots, 1000);
  assert.equal(comparison.candidateShots, 1000);
  assert.equal(comparison.totalVariation, 0);
  assert.ok(comparison.confidenceRadius > 0);
  assert.equal(comparison.equivalent, true);

  const strict = compareCategoricalSamples(
    new Map([
      ['00', 50],
      ['11', 50],
    ]),
    new Map([
      ['00', 90],
      ['11', 10],
    ]),
    0.05,
  );
  assert.ok(strict.totalVariation > 0.05);
  assert.equal(strict.equivalent, false);
});

it('rejects malformed finite-shot histograms', () => {
  assert.throws(
    () => compareCategoricalSamples(new Map([['00', 1.5]]), new Map([['00', 1]])),
    /safe nonnegative integers/,
  );
  assert.throws(
    () => compareCategoricalSamples(new Map([['00', 1]]), new Map([['00', 1]]), 0, 1),
    /confidence/,
  );
});

it('detects relative phase defects in a phase-sensitive fixture suite', () => {
  // H|0> and ZH|0> agree in Z but disagree after the common H suffix.
  const h = ([a, b]: readonly [number, number]): [number, number] => [
    (a + b) / Math.sqrt(2),
    (a - b) / Math.sqrt(2),
  ];
  const candidate = h([1, 0]);
  const reference: [number, number] = [candidate[0], -candidate[1]];
  const measured = ([a, b]: readonly [number, number]) =>
    new Map([
      ['0', a * a],
      ['1', b * b],
    ]);
  const referenceFixtures = new Map([
    ['input-0/z', measured(reference)],
    ['input-0/x', measured(h(reference))],
  ]);
  const candidateFixtures = new Map([
    ['input-0/z', measured(candidate)],
    ['input-0/x', measured(h(candidate))],
  ]);
  const result = compareCategoricalFixtureSuite(referenceFixtures, candidateFixtures, 1e-9);
  assert.equal(result.comparisons.get('input-0/z')?.equivalent, true);
  assert.ok(Math.abs(result.comparisons.get('input-0/x')!.totalVariation - 1) < 1e-9);
  assert.deepEqual(result.mismatches, ['input-0/x']);
  assert.equal(
    evaluateCompilerPassContract(baseline.metrics, { ...baseline.metrics, depth: 18 }, result, [
      'depth',
    ]).valid,
    false,
  );
  assert.equal(
    compareCategoricalFixtureSuite(referenceFixtures, referenceFixtures).equivalent,
    true,
  );
  const missing = compareCategoricalFixtureSuite(
    referenceFixtures,
    new Map([['input-0/z', measured(reference)]]),
  );
  assert.equal(missing.equivalent, false);
  assert.deepEqual(missing.missing, ['input-0/x']);
  const unexpected = compareCategoricalFixtureSuite(
    referenceFixtures,
    new Map([...referenceFixtures, ['unknown', measured(reference)]]),
  );
  assert.equal(unexpected.equivalent, false);
  assert.deepEqual(unexpected.unexpected, ['unknown']);
});

it('uses a one-sided bound including unseen outcomes rather than observed support size', () => {
  const shared = new Map([
    ['00', 500],
    ['11', 500],
  ]);
  const result = compareCategoricalSamples(shared, shared, 0.06, 0.95);
  assert.ok(Math.abs(result.confidenceRadius - Math.sqrt(Math.log(20) / 1000)) < 1e-12);
  assert.equal(result.verdict, 'matches');
  assert.equal(result.lowerConfidenceBound, null);
  assert.equal(compareCategoricalSamples(shared, shared, 0.01).verdict, 'insufficient-evidence');
  const domain = ['00', '01', '10', '11'];
  const disjoint = compareCategoricalSamples(
    new Map([['00', 1000]]),
    new Map([['11', 1000]]),
    0.1,
    0.95,
    domain,
  );
  assert.equal(disjoint.verdict, 'mismatch');
  assert.ok(disjoint.lowerConfidenceBound! > 0.9);
  assert.equal(disjoint.upperConfidenceBound, 1);
  assert.equal(compareCategoricalSamples(shared, shared, 0.1, 0.95, domain).verdict, 'matches');
  assert.throws(
    () => compareCategoricalSamples(shared, shared, 0.1, 0.95, ['00']),
    /Outcome domain/,
  );
  assert.throws(
    () => compareCategoricalSamples(shared, shared, 0.1, 0.95, ['00', '11', '11']),
    /Outcome domain/,
  );
});
