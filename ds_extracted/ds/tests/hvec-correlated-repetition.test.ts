import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateHvecRepetition,
  evaluateHvecCorrelatedRepetition,
  type HvecCorrelatedRepetitionRequest,
} from '../src/research/hvec-repetition-model.js';
import { evaluateHvecJointEvidence } from '../src/research/hvec-joint-estimator.js';
const base = { siteIds: ['a', 'b', 'c'], phaseCorrection: true, maxDenominatorBits: 128 };
const f = (x: { numerator: string; denominator: string }) =>
  Number(x.numerator) / Number(x.denominator);
test('identical per-site Y marginals produce different exact virtual logical risk under shared, exclusive and independent faults', () => {
  const shared = evaluateHvecCorrelatedRepetition({
    ...base,
    outcomes: [
      { pauliWord: 'III', weight: 99 },
      { pauliWord: 'YYY', weight: 1 },
    ],
  });
  const exclusive = evaluateHvecCorrelatedRepetition({
    ...base,
    outcomes: [
      { pauliWord: 'III', weight: 97 },
      { pauliWord: 'YII', weight: 1 },
      { pauliWord: 'IYI', weight: 1 },
      { pauliWord: 'IIY', weight: 1 },
    ],
  });
  const product = evaluateHvecRepetition({
    sites: base.siteIds.map((id) => ({ id, i: 99, x: 0, y: 1, z: 0, denominator: 100 })),
    phaseCorrection: true,
    maxDenominatorBits: 128,
  });
  assert.deepEqual(shared.siteMarginals, exclusive.siteMarginals);
  assert.equal(f(shared.signedNormalizer), 0.98);
  assert.equal(f(exclusive.signedNormalizer), 1);
  assert.equal(f(product.signedNormalizer), 0.999404);
  assert.ok(f(shared.normalizedTransfer![3]![3]!) > f(product.normalizedTransfer![3]![3]!));
  assert.equal(f(exclusive.normalizedTransfer![3]![3]!), 1);
  assert.notEqual(shared.modelDigest, exclusive.modelDigest);
});
test('full product categorical enumeration matches independent DP on both phase policies', () => {
  for (const phaseCorrection of [false, true]) {
    const sites = base.siteIds.map((id, q) => ({
      id,
      i: 5 + q,
      x: 2,
      y: 3,
      z: 1 + q,
      denominator: 11 + 2 * q,
    }));
    const outcomes: Array<HvecCorrelatedRepetitionRequest['outcomes'][number]> = [];
    for (const a of ['I', 'X', 'Y', 'Z'])
      for (const b of ['I', 'X', 'Y', 'Z'])
        for (const c of ['I', 'X', 'Y', 'Z']) {
          const pauliWord = a + b + c;
          let weight = 1;
          for (const [q, p] of [...pauliWord].entries())
            weight *= sites[q]![p.toLowerCase() as 'i' | 'x' | 'y' | 'z'];
          outcomes.push({ pauliWord, weight });
        }
    const joint = evaluateHvecCorrelatedRepetition({ ...base, phaseCorrection, outcomes });
    const independent = evaluateHvecRepetition({ sites, phaseCorrection, maxDenominatorBits: 128 });
    assert.deepEqual(joint.signedTransfer, independent.signedTransfer);
    assert.deepEqual(joint.masses, independent.masses);
    assert.deepEqual(joint.classical, independent.classical);
  }
});
test('correlated all-X fault leaves a cross-axis signed bias invisible in same-axis Z ratio', () => {
  const req = {
    ...base,
    outcomes: [
      { pauliWord: 'III', weight: 99 },
      { pauliWord: 'XXX', weight: 1 },
    ],
  };
  const model = evaluateHvecCorrelatedRepetition(req);
  assert.equal(f(model.normalizedTransfer![3]![3]!), 1);
  assert.ok(f(model.normalizedTransfer![1]![3]!) > 0);
  const o = evaluateHvecJointEvidence(req, {
    modelDigest: model.modelDigest,
    contextId: 'same',
    cohortId: 'off-axis',
    evidenceOrigin: 'synthetic',
    samplingAssumption: 'declared-iid-stationary-joint-shots',
    logicalInput: 'Z+',
    observable: 'X',
    counts: { plusPlus: 500000, plusMinus: 495000, minusPlus: 0, minusMinus: 5000 },
    confidenceFailure: { numerator: 5, denominator: 100 },
  });
  assert.equal(o.idealModelComparison.status, 'not-refuted');
  assert.equal(f(o.numeratorMean), 0.01);
  assert.equal(f(o.denominatorMean), 0.99);
});
test('joint outcome order canonicalizes but invalid, duplicate, zero-total distributions reject', () => {
  const a = { pauliWord: 'III', weight: 99 },
    b = { pauliWord: 'YYY', weight: 1 };
  assert.equal(
    evaluateHvecCorrelatedRepetition({ ...base, outcomes: [a, b] }).modelDigest,
    evaluateHvecCorrelatedRepetition({ ...base, outcomes: [b, a] }).modelDigest,
  );
  assert.throws(() => evaluateHvecCorrelatedRepetition({ ...base, outcomes: [a, a] }), /duplicate/);
  assert.throws(
    () => evaluateHvecCorrelatedRepetition({ ...base, outcomes: [{ ...a, weight: 0 }] }),
    /total weight/,
  );
  assert.throws(
    () =>
      evaluateHvecCorrelatedRepetition({ ...base, outcomes: [{ pauliWord: 'IIX?', weight: 1 }] }),
    /outcome/,
  );
});
