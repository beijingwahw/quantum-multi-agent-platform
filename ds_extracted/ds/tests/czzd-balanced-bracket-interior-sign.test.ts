import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCzzdBalancedBracketInteriorSign } from '../src/research/czzd-balanced-bracket-interior-sign.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) }),
  exactUnitary = Array.from({ length: 8 }, (_, i) =>
    Array.from({ length: 8 }, (_, j) => ({
      realNumerator: i === j ? '1' : '0',
      imaginaryNumerator: '0',
      denominator: '1',
    })),
  );
test('interior sign planner withholds an unresolved actual sign instead of choosing the bracket arbitrarily', () => {
  const r = {
    exactUnitary,
    bracket: {
      left: f(-1),
      right: f(1),
      minimumGridBits: 10,
      maximumGridBits: 20,
      maxRationalBits: 1024,
    },
    census: {
      maxPolynomialProducts: 100_000,
      maxPointReplayEvaluations: 37,
      maxReductionSteps: 200,
      maxSignReplayRefinements: 128,
      initialIntervalBits: 4,
      maximumIntervalBits: 16,
      maxRefinements: 3,
      maxBisectionsPerCensus: 1000,
      sqrtPrecisionBits: 16,
      maxRootRationalBits: 1024,
    },
    declaredLeftSign: 1 as const,
    declaredRightSign: -1 as const,
  };
  assert.equal(certifyCzzdBalancedBracketInteriorSign(r).status, 'interior-sign-withheld');
});
