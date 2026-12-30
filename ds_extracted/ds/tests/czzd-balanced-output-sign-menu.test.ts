import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchCzzdBalancedOutputSignMenu } from '../src/research/czzd-balanced-output-sign-menu.js';
const f = (n: number) => ({ numerator: String(n), denominator: '1' }),
  exactUnitary = Array.from({ length: 8 }, (_, i) =>
    Array.from({ length: 8 }, (_, j) => ({
      realNumerator: i === j ? '1' : '0',
      imaginaryNumerator: '0',
      denominator: '1',
    })),
  );
test('bounded output sign menu withholds rather than assigning degenerate root signs or incomplete menu', () => {
  const r = {
    exactUnitary,
    etaMenu: [f(-1), f(1)],
    census: {
      maxPolynomialProducts: 100_000,
      maxPointReplayEvaluations: 73,
      maxReductionSteps: 200,
      maxSignReplayRefinements: 128,
      initialIntervalBits: 4,
      maximumIntervalBits: 16,
      maxRefinements: 3,
      maxBisectionsPerCensus: 1000,
      sqrtPrecisionBits: 16,
      maxRootRationalBits: 1024,
    },
    maxRationalBits: 1024,
    maxPointEvaluations: 2,
    maxTotalPolynomialProductReservation: 200_000,
  };
  assert.equal(searchCzzdBalancedOutputSignMenu(r).status, 'output-sign-menu-point-withheld');
  assert.equal(
    searchCzzdBalancedOutputSignMenu({ ...r, maxTotalPolynomialProductReservation: 1 }).status,
    'output-sign-menu-budget-exhausted',
  );
  assert.throws(
    () => searchCzzdBalancedOutputSignMenu({ ...r, etaMenu: [f(1), f(-1)] }),
    /strictly increasing/,
  );
});
