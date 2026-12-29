import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifySimultaneousKrausExtraction,
  extractExactKrausRankOne,
} from '../src/research/exact-kraus-rank-one-extraction.js';
const c = (re: number, im = 0, d = 1) => ({
  realNumerator: re,
  imaginaryNumerator: im,
  denominator: d,
});
const frac = (numerator: number, denominator = 1) => ({
  numerator: String(numerator),
  denominator: String(denominator),
});
test('singular PSD support excludes an off-range direction and extracts an exact on-range coefficient', () => {
  const got = extractExactKrausRankOne({
    contextId: 'rank one',
    basis: ['I', 'X'],
    chi: [
      [c(1), c(0, -1)],
      [c(0, 1), c(1)],
    ],
    candidates: [
      { id: 'off', vector: [c(1), c(0)] },
      { id: 'on', vector: [c(1), c(0, 1)] },
    ],
    maxRationalBits: 256,
  });
  assert.equal(got.initialRank, 1);
  assert.deepEqual(
    got.extracted.map((x) => x.coefficient),
    [frac(0), frac(1)],
  );
  assert.deepEqual(
    got.extracted.map((x) => x.residualRank),
    [1, 0],
  );
  assert.equal(got.residualPositiveSemidefinite, true);
  assert.deepEqual(got.residualTrace, frac(0));
  assert.equal(got.tracePreservationClaimed, false);
});
test('maximal extraction saturates a residual nullspace, and sequential ordering matters', () => {
  const base = {
    contextId: 'order',
    basis: ['I', 'X'],
    chi: [
      [c(2), c(0)],
      [c(0), c(1)],
    ],
    maxRationalBits: 256,
  };
  const a = { id: 'sum', vector: [c(1), c(1)] },
    b = { id: 'first', vector: [c(1), c(0)] };
  const got = extractExactKrausRankOne({ ...base, candidates: [a, b] });
  assert.deepEqual(
    got.extracted.map((x) => x.coefficient),
    [frac(2, 3), frac(0)],
  );
  const reversed = extractExactKrausRankOne({ ...base, candidates: [b, a] });
  assert.deepEqual(
    reversed.extracted.map((x) => x.coefficient),
    [frac(2), frac(0)],
  );
  assert.equal(got.globalSdpOptimalityClaimed, false);
});
test('non-Hermitian and indefinite fitted matrices cannot be accepted as CP evidence', () => {
  const base = {
    contextId: 'invalid',
    basis: ['I', 'X'],
    candidates: [{ id: 'a', vector: [c(1), c(0)] }],
    maxRationalBits: 256,
  };
  assert.throws(
    () =>
      extractExactKrausRankOne({
        ...base,
        chi: [
          [c(1), c(1)],
          [c(0), c(1)],
        ],
      }),
    /Hermitian/,
  );
  assert.throws(
    () =>
      extractExactKrausRankOne({
        ...base,
        chi: [
          [c(0), c(1)],
          [c(1), c(1)],
        ],
      }),
    /semidefinite/,
  );
  assert.throws(
    () =>
      extractExactKrausRankOne({
        ...base,
        chi: [
          [c(1), c(2)],
          [c(2), c(1)],
        ],
      }),
    /semidefinite/,
  );
  assert.throws(
    () =>
      extractExactKrausRankOne({
        ...base,
        chi: [
          [c(1), c(0)],
          [c(0), c(1)],
        ],
        candidates: [{ id: 'z', vector: [c(0), c(0)] }],
      }),
    /nonzero/,
  );
});

test('exact primal-dual gap proves simultaneous optimum and refutes greedy global claim', () => {
  const base = {
    contextId: 'sdp',
    basis: ['I', 'X'],
    chi: [
      [c(2), c(0)],
      [c(0), c(1)],
    ],
    maxRationalBits: 256,
    candidates: [
      { id: 'sum', vector: [c(1), c(1)] },
      { id: 'first', vector: [c(1), c(0)] },
    ],
    objectiveWeights: [c(1), c(1)],
    dual: [
      [c(1), c(0)],
      [c(0), c(0)],
    ],
  };
  const optimal = certifySimultaneousKrausExtraction({ ...base, primalCoefficients: [c(0), c(2)] });
  assert.equal(optimal.globalSdpOptimalityProven, true);
  assert.deepEqual(optimal.primalObjective, frac(2));
  assert.deepEqual(optimal.gap, frac(0));
  const greedy = certifySimultaneousKrausExtraction({
    ...base,
    primalCoefficients: [c(2, 0, 3), c(0)],
  });
  assert.equal(greedy.globalSdpOptimalityProven, false);
  assert.deepEqual(greedy.gap, frac(4, 3));
  assert.throws(
    () => certifySimultaneousKrausExtraction({ ...base, primalCoefficients: [c(0), c(3)] }),
    /Primal residual/,
  );
  assert.throws(
    () =>
      certifySimultaneousKrausExtraction({
        ...base,
        primalCoefficients: [c(0), c(2)],
        dual: [
          [c(0), c(0)],
          [c(0), c(0)],
        ],
      }),
    /Dual candidate/,
  );
});
