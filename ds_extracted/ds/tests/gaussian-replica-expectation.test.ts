import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateGaussianReplicaExpectation as evaluate,
  type GaussianReplicaExpectationRequest,
} from '../src/research/gaussian-replica-expectation.js';
const base: GaussianReplicaExpectationRequest = {
  contextId: 'one-particle',
  projectorRealNumerators: [
    [1, 1],
    [1, 1],
  ],
  projectorImagNumerators: [
    [0, 0],
    [0, 0],
  ],
  projectorDenominator: 2,
  siteRegions: [0, 3],
  regionalPermutations: [
    [2, -1],
    [1, 2],
    [1, 2],
  ],
  maxIntegerBits: 8192,
};
test('quarter turn and identity interpolation have nonzero exact finite expectation', () => {
  const r = evaluate(base);
  assert.deepEqual(r.expectation, { realNumerator: '1', imagNumerator: '0', denominator: '2' });
  assert.deepEqual(r.magnitudeSquared, { numerator: '1', denominator: '4' });
  assert.equal(r.phaseDefined, true);
});
test('minus identity convex midpoint gives exactly undefined phase', () => {
  const r = evaluate({
    ...base,
    regionalPermutations: [
      [-1, -2],
      [1, 2],
      [1, 2],
    ],
  });
  assert.equal(r.phaseDefined, false);
  assert.deepEqual(r.expectation, { realNumerator: '0', imagNumerator: '0', denominator: '1' });
});
test('occupied exterior and signed permutation determinant account for Fock sign', () => {
  const r = evaluate({
    ...base,
    projectorRealNumerators: [
      [2, 0],
      [0, 0],
    ],
    regionalPermutations: [
      [2, 1],
      [1, 2],
      [1, 2],
    ],
  });
  assert.deepEqual(r.expectation, { realNumerator: '-1', imagNumerator: '0', denominator: '1' });
  const p = evaluate({
    ...base,
    projectorRealNumerators: [
      [2, 0],
      [0, 0],
    ],
    siteRegions: [3, 0],
  });
  assert.deepEqual(p.expectation, { realNumerator: '1', imagNumerator: '0', denominator: '1' });
});
test('complex Hermitian projector admitted exactly, non-projectors rejected', () => {
  const r = evaluate({
    ...base,
    projectorRealNumerators: [
      [1, 0],
      [0, 1],
    ],
    projectorImagNumerators: [
      [0, -1],
      [1, 0],
    ],
  });
  assert.deepEqual(r.expectation, evaluate(base).expectation);
  assert.throws(
    () =>
      evaluate({
        ...base,
        projectorImagNumerators: [
          [0, 1],
          [1, 0],
        ],
      }),
    /Hermitian/,
  );
  assert.throws(
    () =>
      evaluate({
        ...base,
        projectorRealNumerators: [
          [1, 0],
          [0, 1],
        ],
      }),
    /idempotent/,
  );
});
