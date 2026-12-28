import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateHvecRepetition } from '../src/research/hvec-repetition-model.js';
import {
  evaluateHvecJointEvidence,
  type HvecJointEvidence,
} from '../src/research/hvec-joint-estimator.js';
const model = {
  sites: Array.from({ length: 3 }, (_, i) => ({
    id: String(i),
    i: 97,
    x: 1,
    y: 1,
    z: 1,
    denominator: 100,
  })),
  phaseCorrection: true,
  maxDenominatorBits: 128,
};
const expected = evaluateHvecRepetition(model);
const evidence: HvecJointEvidence = {
  modelDigest: expected.modelDigest,
  contextId: 'ctx',
  cohortId: 'heldout',
  evidenceOrigin: 'synthetic',
  samplingAssumption: 'declared-iid-stationary-joint-shots',
  logicalInput: 'Z+',
  observable: 'Z',
  counts: { plusPlus: 970304000, plusMinus: 0, minusPlus: 29404000, minusMinus: 292000 },
  confidenceFailure: { numerator: 5, denominator: 100 },
};
const f = (x: { numerator: string; denominator: string }) =>
  Number(x.numerator) / Number(x.denominator);
test('matched joint counts reproduce the signed population ratio and confidence interval without clipping', () => {
  const r = evaluateHvecJointEvidence(model, evidence);
  assert.equal(r.status, 'signed-ratio-interval');
  assert.equal(r.idealModelComparison.status, 'not-refuted');
  assert.equal(r.physicalRangeRelation, 'outside');
  assert.ok(f(r.signedRatioInterval![0]) > 1);
  assert.equal(f(r.signedRatioPoint!), f(expected.normalizedTransfer![3]![3]!));
  assert.ok(f(r.simultaneousFailureUpper) <= 0.05);
  const N = r.jointShots,
    obs =
      (evidence.counts.plusPlus +
        evidence.counts.minusPlus -
        evidence.counts.plusMinus -
        evidence.counts.minusMinus) /
      N;
  assert.ok(
    Math.abs(f(r.sharedOutcomeCovariance) - (obs - f(r.numeratorMean) * f(r.denominatorMean))) <
      1e-14,
  );
});
test('small exposure and exact normalizer collapse never provide a finite signed ratio certificate', () => {
  const r = evaluateHvecJointEvidence(model, {
    ...evidence,
    counts: { plusPlus: 1, plusMinus: 0, minusPlus: 0, minusMinus: 0 },
  });
  assert.equal(r.status, 'normalizer-not-certified-positive');
  assert.equal(r.signedRatioInterval, null);
  const balanced = evaluateHvecJointEvidence(model, {
    ...evidence,
    counts: { plusPlus: 50, plusMinus: 50, minusPlus: 50, minusMinus: 50 },
  });
  assert.equal(balanced.signedRatioPoint, null);
  assert.equal(balanced.signedRatioInterval, null);
});
test('wrong signed numerator or timing model identity is refuted rather than presented as fidelity', () => {
  const r = evaluateHvecJointEvidence(model, {
    ...evidence,
    counts: { plusPlus: 0, plusMinus: 100000, minusPlus: 0, minusMinus: 0 },
  });
  assert.equal(r.idealModelComparison.status, 'refuted-by-confidence-interval');
  assert.equal(r.idealModelComparison.numeratorCompatible, false);
  assert.throws(
    () => evaluateHvecJointEvidence(model, { ...evidence, modelDigest: 'other' }),
    /unmatched/,
  );
  const minus = evaluateHvecJointEvidence(model, {
    ...evidence,
    logicalInput: 'Z-',
    counts: {
      plusPlus: evidence.counts.plusMinus,
      plusMinus: evidence.counts.plusPlus,
      minusPlus: evidence.counts.minusMinus,
      minusMinus: evidence.counts.minusPlus,
    },
  });
  assert.equal(minus.idealModelComparison.status, 'not-refuted');
  assert.ok(f(minus.signedRatioInterval![1]) < -1);
});
test('invalid, duplicated identity or unsafe joint-shot arithmetic is rejected', () => {
  assert.throws(() => evaluateHvecJointEvidence(model, { ...evidence, cohortId: '' }), /unmatched/);
  assert.throws(
    () =>
      evaluateHvecJointEvidence(model, {
        ...evidence,
        counts: { ...evidence.counts, plusPlus: -1 },
      }),
    /unmatched/,
  );
  assert.throws(
    () =>
      evaluateHvecJointEvidence(model, {
        ...evidence,
        counts: { ...evidence.counts, plusPlus: Number.MAX_SAFE_INTEGER },
      }),
    /shot count/,
  );
});
