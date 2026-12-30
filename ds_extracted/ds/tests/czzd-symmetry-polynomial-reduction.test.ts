import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reduceCzzdSymmetryPolynomialsModuloCubic } from '../src/research/czzd-symmetry-polynomial-reduction.js';
const f = (n: number) => ({ numerator: String(n), denominator: '1' });
test('exact quotient reduction preserves expressions at cubic roots and verifies polynomial reconstruction', () => {
  const r = {
      balancedCubic: [f(0), f(-1), f(0), f(1)],
      q: [f(1), f(0), f(0), f(0), f(1)],
      p0: [f(0), f(0), f(0), f(1)],
      p1: [f(1)],
      zStar: [f(0), f(0), f(0), f(0), f(0), f(0), f(1)],
      maxReductionSteps: 100,
      maxRationalBits: 1024,
    },
    p = reduceCzzdSymmetryPolynomialsModuloCubic(r);
  assert.equal(p.status, 'reduced-exact-symmetry-polynomials-modulo-cubic');
  assert.deepEqual(p.certificate?.q.remainder, [f(1), f(0), f(1)]);
  assert.deepEqual(p.certificate?.p0.remainder, [f(0), f(1)]);
  assert.deepEqual(p.certificate?.zStar.remainder, [f(0), f(0), f(1)]);
  assert.equal(
    reduceCzzdSymmetryPolynomialsModuloCubic({ ...r, maxReductionSteps: 1 }).status,
    'reduction-budget-exhausted',
  );
});
