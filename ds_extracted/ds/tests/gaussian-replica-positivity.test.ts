import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  certifyGaussianReplicaPositivity as certify,
  type GaussianReplicaPositivityRequest,
  type ReplicaTripleWitness,
} from '../src/research/gaussian-replica-positivity.js';
const M = (numerators: number[][], denominator = 1) => ({ numerators, denominator });
const w = {
  U: M([
    [1, 0],
    [0, -1],
  ]),
  V: M([
    [1, 0],
    [0, -1],
  ]),
  W: M([
    [1, 1],
    [-1, 1],
  ]),
  muNumerator: 1,
  muDenominator: 1,
};
const sets = [
  [0, 1, 2],
  [0, 1, 3],
  [0, 2, 3],
  [1, 2, 3],
] as const;
const base: GaussianReplicaPositivityRequest = {
  contextId: 'quarter-turn',
  regionalPermutations: [
    [2, -1],
    [1, 2],
    [2, -1],
  ],
  witnesses: sets.map((regions) => ({ ...w, regions })),
};
test('rational witnesses certify all four triplets, including exterior identity', () => {
  const r = certify(base);
  assert.equal(r.gaussianThreePositivity, 'certified');
  assert.equal(r.interactingThreePositivity, 'not-assessed');
  for (const v of r.triples)
    assert.deepEqual(v.squaredSingularValueLowerBound, { numerator: '1', denominator: '4' });
});
test('positive individual determinants do not imply a valid convex interpolation', () => {
  const r = certify({
    ...base,
    regionalPermutations: [
      [-1, -2],
      [1, 2],
      [2, -1],
    ],
  });
  assert.equal(r.gaussianThreePositivity, 'witness-not-certified');
  assert.ok(r.triples.some((t) => !t.valid));
  assert.equal(
    certify({
      ...base,
      witnesses: base.witnesses.map((a, i) => (i === 0 ? { ...a, muNumerator: 2 } : a)),
    }).gaussianThreePositivity,
    'witness-not-certified',
  );
});
test('nonorthogonal reality transform and incomplete or nonpermutation inputs refuse certification', () => {
  assert.equal(
    certify({
      ...base,
      witnesses: base.witnesses.map((a) => ({
        ...a,
        U: M([
          [2, 0],
          [0, -1],
        ]),
      })),
    }).gaussianThreePositivity,
    'witness-not-certified',
  );
  assert.throws(
    () =>
      certify({
        ...base,
        regionalPermutations: [
          [1, 1],
          [1, 2],
          [2, -1],
        ],
      }),
    /signed replica/,
  );
  assert.throws(
    () =>
      certify({
        ...base,
        witnesses: [
          ...base.witnesses.slice(0, 3),
          base.witnesses[0]!,
        ] as readonly ReplicaTripleWitness[],
      }),
    /duplicated/,
  );
});
