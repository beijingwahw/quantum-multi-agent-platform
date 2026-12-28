import test from 'node:test';
import assert from 'node:assert/strict';
import { compareSchedulingResults } from '../src/research/scheduling-baseline-report.js';

import { propagateJobShopWindows, validateJobShopSchedule } from '../src/core/job-shop-windows.js';

const q = {
  objective: 10,
  feasible: true,
  wallClockMs: 2,
  resourceCost: { logicalQubits: 4 },
} as const;

test('requires proven classical optimum before allowing an advantage claim', () => {
  const result = compareSchedulingResults(
    { backend: 'cp-sat', objective: 10, provenOptimal: false, wallClockMs: 10, feasible: true },
    q,
  );
  assert.equal(result.conclusion, 'inconclusive');
  assert.equal(result.advantageClaimAllowed, false);
});

test('records a classical win against a proven optimum', () => {
  const result = compareSchedulingResults(
    { backend: 'milp', objective: 12, provenOptimal: true, wallClockMs: 10, feasible: true },
    q,
  );
  assert.equal(result.conclusion, 'classical-baseline-wins');
  assert.equal(result.objectiveGap, 1 / 6);
});

test('does not infer a conclusion from infeasible samples', () => {
  const result = compareSchedulingResults(
    { backend: 'cp-sat', objective: 12, provenOptimal: true, wallClockMs: 10, feasible: true },
    { ...q, feasible: false },
  );
  assert.equal(result.objectiveGap, null);
  assert.equal(result.conclusion, 'inconclusive');
});

test('handles makespan minimisation without reversing the conclusion', () => {
  const result = compareSchedulingResults(
    {
      backend: 'cp-sat',
      objective: 20,
      objectiveSense: 'minimize',
      provenOptimal: true,
      wallClockMs: 10,
      feasible: true,
    },
    {
      ...q,
      objective: 20,
      objectiveSense: 'minimize',
      wallClockMs: 2,
    },
  );
  assert.equal(result.objectiveGap, 0);
  assert.equal(result.quantumMatchesProvenOptimum, true);
  assert.equal(result.advantageClaimAllowed, false);
  assert.equal(result.conclusion, 'quantum-matches-proven-optimum');
});

test('reports a classical win when quantum makespan is larger', () => {
  const result = compareSchedulingResults(
    {
      backend: 'milp',
      objective: 10,
      objectiveSense: 'minimize',
      provenOptimal: true,
      wallClockMs: 10,
      feasible: true,
    },
    { ...q, objective: 12, objectiveSense: 'minimize' },
  );
  assert.equal(result.objectiveGap, 0.2);
  assert.equal(result.conclusion, 'classical-baseline-wins');
  assert.equal(result.advantageClaimAllowed, false);
});

test('rejects comparisons that silently mix objective senses', () => {
  assert.throws(
    () =>
      compareSchedulingResults(
        {
          backend: 'cp-sat',
          objective: 10,
          objectiveSense: 'minimize',
          provenOptimal: true,
          wallClockMs: 10,
          feasible: true,
        },
        { ...q, objectiveSense: 'maximize' },
      ),
    /objectiveSense must match/,
  );
});

test('rejects malformed quantum resource accounting', () => {
  assert.throws(
    () =>
      compareSchedulingResults(
        { backend: 'cp-sat', objective: 10, provenOptimal: true, wallClockMs: 10, feasible: true },
        { ...q, resourceCost: { physicalQubits: -1 } },
      ),
    /resourceCost\.physicalQubits/,
  );
  assert.throws(
    () =>
      compareSchedulingResults(
        { backend: 'cp-sat', objective: 10, provenOptimal: true, wallClockMs: 10, feasible: true },
        { ...q, resourceCost: { depth: 1.5 } },
      ),
    /resourceCost\.depth/,
  );
});

test('rejects a feasible claim better than a proven optimum in either objective sense', () => {
  for (const objectiveSense of ['minimize', 'maximize'] as const) {
    const baseline = {
      backend: 'cp-sat',
      objective: 6,
      objectiveSense,
      provenOptimal: true,
      feasible: true,
      wallClockMs: 10,
    } as const;
    const objective = objectiveSense === 'minimize' ? 5 : 7;
    const result = compareSchedulingResults(baseline, { ...q, objective, objectiveSense });
    assert.equal(result.conclusion, 'evidence-inconsistent');
    assert.equal(result.objectiveGap, -1 / 6);
    assert.equal(result.quantumMatchesProvenOptimum, false);
    assert.equal(result.advantageClaimAllowed, false);
  }
});

test('quarantines inconsistent exact bounds and nonfinite gap diagnostics', () => {
  const baseline = {
    backend: 'milp',
    objective: 6,
    objectiveSense: 'minimize',
    provenOptimal: true,
    feasible: true,
    wallClockMs: 10,
  } as const;
  assert.equal(
    compareSchedulingResults({ ...baseline, objectiveBound: 5 }, { ...q, objective: 6 }).conclusion,
    'evidence-inconsistent',
  );
  assert.equal(
    compareSchedulingResults({ ...baseline, objectiveBound: 7 }, { ...q, objective: 6 }).conclusion,
    'evidence-inconsistent',
  );
  assert.equal(
    compareSchedulingResults({ ...baseline, objectiveBound: 6 }, { ...q, objective: 6 })
      .quantumMatchesProvenOptimum,
    true,
  );
  assert.equal(
    compareSchedulingResults(
      { ...baseline, objective: Number.MAX_VALUE },
      { ...q, objective: -Number.MAX_VALUE },
    ).objectiveGap,
    null,
  );
});

test('checks claimed makespan against an independently validated fixed-resource witness', () => {
  const operations = [
    { id: 'a', resource: 'R1', duration: 3 },
    { id: 'b', resource: 'R1', duration: 1 },
    { id: 'c', resource: 'R2', duration: 5, after: ['b'] },
  ];
  const starts = new Map([
    ['a', 1],
    ['b', 0],
    ['c', 1],
  ]);
  assert.equal(validateJobShopSchedule(operations, starts, 6), 6);
  assert.equal(propagateJobShopWindows(operations, 6).lowerBound, 6);
  assert.equal(validateJobShopSchedule(operations, starts, 5), null);
  const result = compareSchedulingResults(
    {
      backend: 'exact-custom',
      objective: 6,
      objectiveBound: 6,
      objectiveSense: 'minimize',
      provenOptimal: true,
      feasible: true,
      wallClockMs: 10,
    },
    { ...q, objective: 5, objectiveSense: 'minimize' },
  );
  assert.equal(result.conclusion, 'evidence-inconsistent');
});

test('uses a valid global bound even before classical optimality is proven, and rejects impossible quantum objectives', () => {
  for (const objectiveSense of ['maximize', 'minimize'] as const) {
    const sign = objectiveSense === 'maximize' ? 1 : -1;
    const baseline = {
      backend: 'cp-sat',
      objective: 10,
      objectiveSense,
      objectiveBound: 10 + 3 * sign,
      provenOptimal: false,
      feasible: true,
      wallClockMs: 10,
    } as const;
    const within = compareSchedulingResults(baseline, {
      ...q,
      objective: 10 + 2 * sign,
      objectiveSense,
    });
    assert.equal(within.conclusion, 'inconclusive');
    assert.equal(within.quantumAbsoluteGapUpperBound, 1);
    assert.equal(within.advantageClaimAllowed, false);
    const onBound = compareSchedulingResults(baseline, {
      ...q,
      objective: 10 + 3 * sign,
      objectiveSense,
    });
    assert.equal(onBound.quantumAbsoluteGapUpperBound, 0);
    assert.equal(onBound.quantumMatchesProvenOptimum, false);
    const impossible = compareSchedulingResults(baseline, {
      ...q,
      objective: 10 + 4 * sign,
      objectiveSense,
    });
    assert.equal(impossible.conclusion, 'evidence-inconsistent');
    assert.equal(impossible.quantumAbsoluteGapUpperBound, null);
    assert.equal(
      compareSchedulingResults(
        { ...baseline, feasible: false },
        { ...q, objective: 10 + 4 * sign, objectiveSense },
      ).conclusion,
      'evidence-inconsistent',
    );
  }
});

test('reports a conditional additive gap to a proven optimum without relying on relative scaling', () => {
  const baseline = {
    backend: 'milp',
    objective: 0,
    objectiveSense: 'minimize',
    provenOptimal: true,
    feasible: true,
    wallClockMs: 1,
  } as const;
  const result = compareSchedulingResults(baseline, { ...q, objective: 2 });
  assert.equal(result.objectiveGap, null);
  assert.equal(result.quantumAbsoluteGapUpperBound, 2);
  assert.equal(
    compareSchedulingResults({ ...baseline, feasible: false }, q).conclusion,
    'evidence-inconsistent',
  );
  assert.equal(
    compareSchedulingResults(baseline, { ...q, feasible: false }).quantumAbsoluteGapUpperBound,
    null,
  );
  assert.equal(
    compareSchedulingResults({ ...baseline, provenOptimal: false }, q).quantumAbsoluteGapUpperBound,
    null,
  );
});

test('requires matching problem identity when supplied and rejects untrusted runtime flag values', () => {
  const baseline = {
    backend: 'cp-sat',
    objective: 10,
    provenOptimal: true,
    feasible: true,
    wallClockMs: 1,
  } as const;
  assert.equal(
    compareSchedulingResults(
      { ...baseline, problemDigest: 'problem-A' },
      { ...q, problemDigest: 'problem-A' },
    ).quantumMatchesProvenOptimum,
    true,
  );
  assert.throws(
    () =>
      compareSchedulingResults(
        { ...baseline, problemDigest: 'problem-A' },
        { ...q, problemDigest: 'problem-B' },
      ),
    /problemDigest/,
  );
  assert.throws(
    () => compareSchedulingResults(baseline, { ...q, problemDigest: 'problem-A' }),
    /problemDigest/,
  );
  assert.throws(
    () => compareSchedulingResults({ ...baseline, problemDigest: '' }, { ...q, problemDigest: '' }),
    /problemDigest/,
  );
  assert.throws(
    () => compareSchedulingResults({ ...baseline, backend: 'unknown' as never }, q),
    /backend/,
  );
  assert.throws(
    () => compareSchedulingResults({ ...baseline, provenOptimal: 'false' as never }, q),
    /boolean/,
  );
  assert.throws(
    () => compareSchedulingResults(baseline, { ...q, feasible: 'false' as never }),
    /boolean/,
  );
});

test('does not round a noninteger additive certificate below the exact binary64 difference', () => {
  const result = compareSchedulingResults(
    {
      backend: 'cp-sat',
      objective: 0,
      objectiveBound: 1,
      provenOptimal: false,
      feasible: true,
      wallClockMs: 1,
    },
    { ...q, objective: -Number.MIN_VALUE },
  );
  assert.equal(1 - -Number.MIN_VALUE, 1);
  assert.equal(result.quantumAbsoluteGapUpperBound, 1 + Number.EPSILON);
});
