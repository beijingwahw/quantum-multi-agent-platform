import assert from 'node:assert/strict';
import test from 'node:test';
import {
  boundCommutingAugustinCapacity as bound,
  searchBinaryAugustinCapacity as search,
} from '../src/research/commuting-augustin-capacity.js';
const close = (a: number, b: number, t = 1e-10) => assert.ok(Math.abs(a - b) <= t, `${a} != ${b}`);
test('cost-constrained orthogonal channel matches exact binary Shannon entropy at its boundary', () => {
  const model = {
    rows: [
      [1, 0],
      [0, 1],
    ],
    costs: [0, 1],
    costCap: { numerator: 1, denominator: 4 },
    order: 0.5,
  };
  const result = bound({ ...model, inputWeights: [3, 1], auxiliaryWeights: [3, 1], rateNats: 0.2 });
  const entropy = -0.25 * Math.log(0.25) - 0.75 * Math.log(0.75);
  close(result.lowerNats, entropy);
  close(result.upperNats, entropy);
  close(result.orderContribution!.lowerNats, entropy - 0.2);
  assert.equal(result.orderContribution!.eligibleRandomCodingOrder, true);
  const grid = search({ ...model, gridDenominator: 64 });
  close(grid.lowerNats, entropy);
  close(grid.upperNats, entropy);
});
test('binary symmetric channel capacity witness matches analytic order-half expression', () => {
  const result = bound({
    rows: [
      [9, 1],
      [1, 9],
    ],
    costs: [0, 0],
    costCap: { numerator: 0, denominator: 1 },
    order: 0.5,
    inputWeights: [1, 1],
    auxiliaryWeights: [1, 1],
  });
  const capacity = -2 * Math.log((Math.sqrt(0.9) + Math.sqrt(0.1)) / Math.SQRT2);
  close(result.lowerNats, capacity);
  close(result.upperNats, capacity);
  close(result.gradient[0]!, result.gradient[1]!);
});
test('asymmetric cost channel grid gives a continuous capacity enclosure, not a grid-only upper', () => {
  const model = {
    rows: [
      [97, 3],
      [17, 83],
    ],
    costs: [0, 3],
    costCap: { numerator: 11, denominator: 10 },
    order: 0.7,
  };
  const result = search({ ...model, gridDenominator: 128 });
  assert.ok(result.gapNats < 0.015);
  const lowerWitness = bound({ ...model, ...result.lowerWitness });
  close(lowerWitness.lowerNats, result.lowerNats);
  const upperWitness = bound({ ...model, inputWeights: [1, 0], ...result.upperWitness });
  close(upperWitness.upperNats, result.upperNats);
  // Independent dense scalar census: approximately solve fixed-P minimization.
  let averageGridMax = 0;
  for (let i = 0; i <= 100; i++) {
    const p = (i / 100) * (11 / 30);
    let f = Infinity;
    for (let j = 1; j < 1000; j++) {
      const q = j / 1000,
        s = model.order;
      const divergence = (r: number) =>
        -Math.log(r ** s * (1 - q) ** (1 - s) + (1 - r) ** s * q ** (1 - s)) / (1 - s);
      f = Math.min(f, (1 - p) * divergence(0.97) + p * divergence(0.17));
    }
    averageGridMax = Math.max(averageGridMax, f);
  }
  assert.ok(
    averageGridMax >= result.lowerNats - 0.002 && averageGridMax <= result.upperNats + 0.002,
  );
});
test('witness feasibility, strict auxiliary support and model domain fail closed', () => {
  const base = {
    rows: [
      [9, 1],
      [3, 7],
    ],
    costs: [0, 1],
    costCap: { numerator: 1, denominator: 4 },
    order: 0.4,
    inputWeights: [3, 1],
    auxiliaryWeights: [1, 1],
  };
  assert.throws(() => bound({ ...base, inputWeights: [1, 1] }), /violates/);
  assert.throws(() => bound({ ...base, auxiliaryWeights: [1, 0] }), /probability masses/);
  assert.throws(() => bound({ ...base, order: 1 }), /bounded/);
  assert.throws(() => bound({ ...base, costs: [1, 2] }), /infeasible/);
  assert.equal(
    bound({ ...base, rateNats: 0.1 }).orderContribution?.eligibleRandomCodingOrder,
    false,
  );
});
