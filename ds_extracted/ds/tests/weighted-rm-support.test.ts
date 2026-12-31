import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  certifyWeightedRmSupport,
  type WeightedRmSupportRequest,
} from '../src/research/weighted-rm-support.js';
const pair: WeightedRmSupportRequest = {
  prime: 7,
  variables: 4,
  rmDegree: 6,
  weightTerms: [1, 2, 3, 4, 5].map((e, i) => ({
    powers: [e, 0, 0, 0],
    coefficient: [3, 6, 0, 4, 1][i]!,
  })),
  maxWork: 20_000_000,
};
const sphere: WeightedRmSupportRequest = {
  prime: 7,
  variables: 4,
  rmDegree: 7,
  weightTerms: Array.from({ length: 4 }, (_, i) => ({
    powers: Array.from({ length: 4 }, (_, j) => (i === j ? 2 : 0)),
    coefficient: 1,
  })),
  maxWork: 20_000_000,
};
test('paired-cap support and exact finite-field rank reproduce published one-magic-state-class construction', () => {
  const a = certifyWeightedRmSupport(pair);
  assert.equal(a.weightDegree, 5);
  assert.equal(a.degreeCap, 5);
  assert.equal(a.supportPoints, 686);
  assert.equal(a.outputClassPoints, 686);
  assert.equal(a.fullRank, 140);
  assert.equal(a.outputRank, 140);
  assert.deepEqual(a.exponentHistogram, [1715, 343, 0, 0, 0, 0, 343]);
  assert.equal(a.rawMagicStateTypes, 1);
  // The paper's proposed 94 outputs imply 592 inputs, but this rank
  // calculation alone cannot prove a chosen puncture set or distance.
  assert.ok(94 <= a.outputRank);
  assert.equal(a.supportPoints - 94, 592);
});
test('sphere basis and output-class rank reproduce the distinct 326/291 rank limits', () => {
  const a = certifyWeightedRmSupport(sphere);
  assert.equal(a.fullRank, 326);
  assert.equal(a.outputRank, 291);
  assert.equal(a.supportPoints, 2016);
  assert.equal(a.outputClassPoints, 672);
  assert.deepEqual(a.exponentHistogram, [385, 336, 336, 336, 336, 336, 336]);
  assert.equal(a.rawMagicStateTypes, 3);
});
test('small weighted polynomial: independent full-grid pair/triple sums are zero', () => {
  const r: WeightedRmSupportRequest = {
    prime: 5,
    variables: 2,
    rmDegree: 1,
    maxWork: 100000,
    weightTerms: [
      { powers: [2, 0], coefficient: 1 },
      { powers: [0, 0], coefficient: 1 },
    ],
  };
  const a = certifyWeightedRmSupport(r);
  assert.equal(a.supportPoints, 15);
  assert.equal(a.fullRank, 3);
  const grid = Array.from({ length: 25 }, (_, i) => [i % 5, Math.floor(i / 5)]);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      for (let k = 0; k < 3; k++) {
        let triple = 0,
          pair = 0;
        for (const [x, y] of grid) {
          const v = [1, x!, y!],
            g = (x! * x! + 1) % 5;
          pair = (pair + g * v[i]! * v[j]!) % 5;
          triple = (triple + g * v[i]! * v[j]! * v[k]!) % 5;
        }
        assert.equal(pair, 0);
        assert.equal(triple, 0);
      }
});
test('reject degree violation, zero polynomial and an exhausted exact rank budget', () => {
  assert.throws(() => certifyWeightedRmSupport({ ...pair, rmDegree: 7 }), /degree certificate/);
  assert.throws(
    () =>
      certifyWeightedRmSupport({
        ...pair,
        weightTerms: [{ powers: [0, 0, 0, 0], coefficient: 7 }],
      }),
    /nonzero/,
  );
  assert.throws(() => certifyWeightedRmSupport({ ...pair, maxWork: 10 }), /work budget/);
});
