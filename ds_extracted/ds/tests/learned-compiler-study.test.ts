import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { evaluateLearnedCompilerStudy } from '../src/research/learned-compiler-study.js';
import type {
  LearnedCompilerProtocol,
  MirrorStudyPair,
} from '../src/research/learned-compiler-study.js';

const protocol: LearnedCompilerProtocol = {
  protocolId: 'synthetic-preregistered',
  frozenModelDigest: 'fixed-policy',
  backendId: 'synthetic-device',
  evidenceOrigin: 'synthetic',
  planFrozenAtMs: 1000,
  modelFrozenAtMs: 1100,
  trainCircuitDigests: ['train-1'],
  validationCircuitDigests: ['validation-1'],
  fixtures: [
    { circuitDigest: 'test-a', idealOutcome: '01', evaluationShots: 10000 },
    { circuitDigest: 'test-b', idealOutcome: '10', evaluationShots: 10000 },
  ],
  baselineTrainingShots: 500,
  correctedTrainingShots: 500,
  maxTotalShotsPerArm: 21000,
  maxPairGapMs: 100,
  maxProbeAgeMs: 500,
  confidence: 0.95,
  minMeanGain: 0.1,
  independentFixedShots: true,
};

function pair(digest: string, outcome: string): MirrorStudyPair {
  const common = {
    backendId: protocol.backendId,
    calibrationEpoch: 'epoch-2',
    evidenceOrigin: protocol.evidenceOrigin,
    evaluationShots: 10000,
  };
  return {
    circuitDigest: digest,
    idealOutcome: outcome,
    modelDigest: protocol.frozenModelDigest,
    baseline: {
      ...common,
      executionId: digest + '-baseline',
      observedAtMs: 2000,
      idealHits: 5000,
      extraShots: 100,
    },
    corrected: {
      ...common,
      executionId: digest + '-corrected',
      observedAtMs: 2050,
      idealHits: 7000,
      extraShots: 0,
    },
    probe: {
      artifactId: digest + '-probe',
      circuitDigest: digest,
      backendId: protocol.backendId,
      calibrationEpoch: 'epoch-2',
      evidenceOrigin: protocol.evidenceOrigin,
      observedAtMs: 1900,
      shots: 100,
    },
  };
}
const pairs = [pair('test-a', '01'), pair('test-b', '10')];

describe('Frozen learned compiler mirror study evidence', () => {
  it('establishes a synthetic fixed-set gain only with matched total costs', () => {
    const r = evaluateLearnedCompilerStudy(protocol, pairs);
    assert.equal(r.eligible, true);
    assert.equal(r.baselineTotalShots, 20700);
    assert.equal(r.correctedTotalShots, 20700);
    assert.ok(Math.abs(r.meanGain! - 0.2) < 1e-12);
    assert.ok(r.gainLowerBound! > 0.1);
    assert.ok(Math.abs(r.gainLowerBound! - (0.2 - Math.sqrt(Math.log(20) / 20000))) < 1e-12);
    assert.equal(r.advantageClaimAllowed, false);
    assert.equal(r.evidenceOrigin, 'synthetic');
  });

  it('rejects unequal total training/probe costs even with identical outcome measurements', () => {
    const r = evaluateLearnedCompilerStudy({ ...protocol, correctedTrainingShots: 501 }, pairs);
    assert.equal(r.eligible, false);
    assert.equal(r.meanGain, null);
    assert.ok(r.reasons.includes('unequal-total-shots'));
    assert.ok(
      evaluateLearnedCompilerStudy(
        { ...protocol, maxTotalShotsPerArm: 20699 },
        pairs,
      ).reasons.includes('total-shot-budget'),
    );
  });

  it('blocks train-test overlap, unplanned and missing circuits, model updates and reused artifacts', () => {
    assert.ok(
      evaluateLearnedCompilerStudy(
        { ...protocol, trainCircuitDigests: ['test-a'] },
        pairs,
      ).reasons.includes('split-leakage'),
    );
    assert.ok(
      evaluateLearnedCompilerStudy(protocol, pairs.slice(0, 1)).reasons.includes(
        'missing-test-circuit',
      ),
    );
    assert.ok(
      evaluateLearnedCompilerStudy(protocol, [
        pairs[0]!,
        { ...pairs[1]!, modelDigest: 'adapted-on-test' },
      ]).reasons.includes('model-not-frozen'),
    );
    assert.ok(
      evaluateLearnedCompilerStudy(protocol, [
        pairs[0]!,
        { ...pairs[1]!, probe: { ...pairs[1]!.probe, artifactId: pairs[0]!.probe.artifactId } },
      ]).reasons.includes('reused-probe-artifact'),
    );
    assert.ok(
      evaluateLearnedCompilerStudy(protocol, [pairs[0]!, pairs[0]!]).reasons.includes(
        'duplicate-pair',
      ),
    );
  });

  it('enforces fixture identity, temporal ordering, calibration and fixed-shot assumptions', () => {
    const a = pairs[0]!;
    const b = pairs[1]!;
    assert.ok(
      evaluateLearnedCompilerStudy(protocol, [{ ...a, idealOutcome: '11' }, b]).reasons.includes(
        'fixture-or-shot-mismatch',
      ),
    );
    assert.ok(
      evaluateLearnedCompilerStudy(protocol, [
        { ...a, probe: { ...a.probe, observedAtMs: 100 } },
        b,
      ]).reasons.includes('observed-before-freeze'),
    );
    assert.ok(
      evaluateLearnedCompilerStudy(protocol, [
        { ...a, probe: { ...a.probe, observedAtMs: 3000 } },
        b,
      ]).reasons.includes('probe-not-fresh'),
    );
    assert.ok(
      evaluateLearnedCompilerStudy(protocol, [
        { ...a, corrected: { ...a.corrected, calibrationEpoch: 'other' } },
        b,
      ]).reasons.includes('calibration-epoch-mismatch'),
    );
    assert.ok(
      evaluateLearnedCompilerStudy(
        { ...protocol, independentFixedShots: false },
        pairs,
      ).reasons.includes('fixed-iid-assumption-missing'),
    );
  });

  it('reports uncertain gains conservatively and rejects invalid counts', () => {
    const r = evaluateLearnedCompilerStudy(
      protocol,
      pairs.map((p) => ({ ...p, corrected: { ...p.corrected, idealHits: 5020 } })),
    );
    assert.equal(r.eligible, false);
    assert.ok(r.reasons.includes('gain-not-established'));
    assert.equal(r.advantageClaimAllowed, false);
    assert.throws(() =>
      evaluateLearnedCompilerStudy(protocol, [
        { ...pairs[0]!, baseline: { ...pairs[0]!.baseline, idealHits: 10001 } },
      ]),
    );
    assert.throws(() => evaluateLearnedCompilerStudy({ ...protocol, confidence: 1 }, pairs));
  });
});
