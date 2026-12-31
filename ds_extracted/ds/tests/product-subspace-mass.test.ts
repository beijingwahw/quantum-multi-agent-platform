import assert from 'node:assert/strict';
import test from 'node:test';
import {
  certifyProductSubspaceMass as certify,
  type ProductSubspaceMassRequest,
} from '../src/research/product-subspace-mass.js';
const base = {
  rowLimit: 2,
  columnLimit: 2,
  maxNodes: 10000,
  maxIntegerBits: 128,
  mode: 'exact-reference-mass' as const,
};
const numerator = (x: { numerator: string }) => Number(x.numerator);
test('equal determinant budget detects a structural Cartesian-product support loss', () => {
  const result = certify({
    ...base,
    weights: [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
  });
  assert.equal(result.status, 'optimal');
  assert.equal(numerator(result.product.lower), 2);
  assert.equal(numerator(result.arbitrary.mass), 3);
  assert.deepEqual(result.structuralSupportGainLower, { numerator: '1', denominator: '3' });
  assert.deepEqual(result.referenceInfidelity?.strengthenedLower, {
    numerator: '1',
    denominator: '3',
  });
});
test('per-column relaxation strengthens the reference marginal-tail bound when marginals are incompatible', () => {
  const result = certify({
    ...base,
    rowLimit: 1,
    columnLimit: 1,
    weights: [
      [5, 0, 0],
      [0, 4, 4],
      [0, 4, 4],
    ],
  });
  assert.equal(result.status, 'optimal');
  assert.equal(numerator(result.product.marginalUpper), 8);
  assert.equal(numerator(result.product.upper), 5);
  assert.equal(numerator(result.referenceInfidelity!.marginalLower), 13);
  assert.equal(numerator(result.referenceInfidelity!.strengthenedLower), 16);
});
function subsets(n: number, k: number): number[][] {
  const out: number[][] = [];
  for (let mask = 0; mask < 1 << n; mask++) {
    const ids = Array.from({ length: n }, (_, i) => i).filter((i) => (mask & (1 << i)) !== 0);
    if (ids.length === k) out.push(ids);
  }
  return out;
}
test('128 independent rectangle enumeration fixtures verify exact optimum, bounded interval and replayable witness', () => {
  let seed = 83627;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  let genuinelyBounded = 0;
  for (let trial = 0; trial < 128; trial++) {
    const R = 2 + random(5),
      C = 2 + random(5),
      rowLimit = 1 + random(R),
      columnLimit = 1 + random(C);
    const weights = Array.from({ length: R }, () => Array.from({ length: C }, () => random(10)));
    weights[0]![0]! += 1;
    const score = (rows: readonly number[], cols: readonly number[]) =>
      rows.reduce((sum, r) => sum + cols.reduce((s, c) => s + weights[r]![c]!, 0), 0);
    const exact = Math.max(
      ...subsets(R, rowLimit).flatMap((rows) =>
        subsets(C, columnLimit).map((cols) => score(rows, cols)),
      ),
    );
    const request = { ...base, weights, rowLimit, columnLimit };
    const result = certify(request);
    assert.equal(result.status, 'optimal');
    assert.equal(numerator(result.product.lower), exact);
    assert.equal(score(result.product.rows, result.product.columns), exact);
    const bounded = certify({ ...request, maxNodes: 1 });
    assert.ok(numerator(bounded.product.lower) <= exact);
    assert.ok(numerator(bounded.product.upper) >= exact);
    assert.equal(
      score(bounded.product.rows, bounded.product.columns),
      numerator(bounded.product.lower),
    );
    if (bounded.status === 'bounded') genuinelyBounded++;
  }
  assert.ok(genuinelyBounded > 0);
});
test('empirical count mode deliberately omits state fidelity; large integer masses preserve exact identities', () => {
  const result = certify({
    ...base,
    rowLimit: 1,
    columnLimit: 1,
    mode: 'empirical-counts',
    weights: [
      ['9007199254740993', '1'],
      ['0', '5'],
    ],
  });
  assert.equal(result.referenceInfidelity, null);
  assert.equal(result.product.lower.numerator, '9007199254740993');
  assert.equal(result.totalMass, '9007199254740999');
});
test('invalid mass, bounds, rectangular structure and count model fail closed', () => {
  const request: ProductSubspaceMassRequest = {
    ...base,
    weights: [
      [1, 2],
      [3, 4],
    ],
  };
  assert.throws(() => certify({ ...request, weights: [[1], [2, 3]] }), /bounded/);
  assert.throws(
    () =>
      certify({
        ...request,
        weights: [
          [0, 0],
          [0, 0],
        ],
      }),
    /Empty/,
  );
  assert.throws(
    () =>
      certify({
        ...request,
        weights: [
          [1, -1],
          [0, 0],
        ],
      }),
    /mass integer/,
  );
  assert.throws(() => certify({ ...request, maxIntegerBits: 2 }), /budget/);
  assert.throws(() => certify({ ...request, rowLimit: 3 }), /bounded/);
});
