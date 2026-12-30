import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reduceCzzdSymmetryPolynomialsModuloCubic } from '../src/research/czzd-symmetry-polynomial-reduction.js';
import { verifyCzzdSymmetryPolynomialReduction } from '../src/research/czzd-symmetry-polynomial-reduction-replay.js';
const f = (n: number) => ({ numerator: String(n), denominator: '1' });
test('independent convolution proves all four exact quotient identities and rejects changed remainder', () => {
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
  assert.equal(
    verifyCzzdSymmetryPolynomialReduction(r, p).status,
    'verified-exact-symmetry-cubic-remainders',
  );
  const forged = structuredClone(p);
  if (!forged.certificate) throw new Error('missing certificate');
  forged.certificate.q.remainder[0] = f(2);
  assert.equal(verifyCzzdSymmetryPolynomialReduction(r, forged).status, 'proof-mismatch');
});
