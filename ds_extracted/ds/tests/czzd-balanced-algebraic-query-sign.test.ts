import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCzzdBalancedAlgebraicQuerySign } from '../src/research/czzd-balanced-algebraic-query-sign.js';
const f = (n: number) => ({ numerator: String(n), denominator: '1' });
test('exact high-degree query sign at a nonrational balanced root is verified without approximating the root', () => {
  const r = {
    reduction: {
      balancedCubic: [f(6), f(-2), f(-3), f(1)],
      queryPolynomial: Array.from({ length: 73 }, (_, i) => f(i === 72 ? 1 : i === 1 ? -1 : 0)),
      maxSteps: 100,
      maxRationalBits: 2048,
    },
    isolatedRootInterval: { left: f(1), right: f(2) },
    maxIndependentRefinements: 256,
  };
  const p = certifyCzzdBalancedAlgebraicQuerySign(r);
  assert.equal(p.status, 'certified-original-polynomial-sign-at-single-balanced-root');
  assert.equal(p.certificate?.sign, 'positive');
  assert.equal(p.certificate?.numericEqualityToReducedPolynomialAsserted, false);
  assert.equal(
    certifyCzzdBalancedAlgebraicQuerySign({ ...r, reduction: { ...r.reduction, maxSteps: 1 } })
      .status,
    'positive-reduction-withheld',
  );
});
