import assert from 'node:assert/strict';
import { test } from 'node:test';
import { censusCzzdBalancedOutputSigns } from '../src/research/czzd-balanced-output-sign-census.js';
const exactUnitary = Array.from({ length: 8 }, (_, i) =>
    Array.from({ length: 8 }, (_, j) => ({
      realNumerator: i === j ? '1' : '0',
      imaginaryNumerator: '0',
      denominator: '1',
    })),
  ),
  outputBasis = {
    u: { numerator: '1', denominator: '1' },
    v: { numerator: '0', denominator: '1' },
  };
test('balanced output sign census does not invent sign products for degenerate cubic', () => {
  const r = {
    cubic: { exactUnitary, outputBasis, maxRationalBits: 1024 },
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
  };
  assert.equal(censusCzzdBalancedOutputSigns(r).status, 'balanced-cubic-degenerate-or-withheld');
});
