import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allocateCertifiedPassiveMidpointSteps } from '../src/research/exact-passive-midpoint-allocation.js';
const c = (realNumerator: number) => ({ realNumerator, imaginaryNumerator: 0, denominator: 1 });
const segment = (factor: number) => ({
  transport: [[c(0)]],
  dissipationFactor: [[c(factor)]],
  stepNumerator: 1,
  stepDenominator: 1,
});
const base = {
  steps: [segment(1), segment(2)],
  maxRationalBits: 1024,
  maxWork: 100000,
  maxSubsteps: 40,
  toleranceNumerator: 1,
  toleranceDenominator: 4,
};
test('exact greedy midpoint allocation matches exhaustive integer counts for heterogeneous loss', () => {
  const result = allocateCertifiedPassiveMidpointSteps(base);
  assert.equal(result.status, 'certified');
  let minimum: number | null = null,
    best: number[] | null = null;
  for (let n = 1; n <= 40; n++)
    for (let m = 1; n + m <= 40; m++) {
      // (5/12)(1/n² + 64/m²) ≤ 1/4, compare exact integers.
      if (
        5n * (BigInt(m) ** 2n + 64n * BigInt(n) ** 2n) <= 3n * BigInt(n * m) ** 2n &&
        (minimum === null || n + m < minimum)
      ) {
        minimum = n + m;
        best = [n, m];
      }
    }
  assert.ok(best);
  assert.equal(result.certificate?.totalSubsteps, minimum);
  const counts = result.certificate?.substepsPerInterval;
  assert.ok(counts && counts[1]! > counts[0]!);
  assert.equal(result.certificate?.refined.finiteMidpoint.losses.length, minimum);
  assert.equal(
    allocateCertifiedPassiveMidpointSteps({ ...base, maxSubsteps: 2 }).status,
    'declared-substep-cap-insufficient',
  );
  assert.equal(
    allocateCertifiedPassiveMidpointSteps({ ...base, maxWork: 1 }).status,
    'work-budget-exhausted',
  );
});
