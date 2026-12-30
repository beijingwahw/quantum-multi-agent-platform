import assert from 'node:assert/strict';
import { test } from 'node:test';
import { constructCzzdRationalOutputSymmetryPolynomials } from '../src/research/czzd-rational-output-symmetry-polynomials.js';
import { verifyCzzdRationalOutputSymmetryPolynomials } from '../src/research/czzd-rational-output-symmetry-polynomials-replay.js';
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
test('37 direct and 73 polynomial point evaluations independently establish all bounded output-symmetry polynomial identities', () => {
  const r = {
      cubic: { exactUnitary, outputBasis, maxRationalBits: 1024 },
      maxPolynomialProducts: 100_000,
    },
    p = constructCzzdRationalOutputSymmetryPolynomials(r);
  assert.equal(
    verifyCzzdRationalOutputSymmetryPolynomials(r, p, 73).status,
    'verified-complete-output-symmetry-polynomial-identities',
  );
  assert.equal(
    verifyCzzdRationalOutputSymmetryPolynomials(r, p, 36).status,
    'point-replay-budget-exhausted',
  );
  const forged = structuredClone(p);
  if (!forged.certificate) throw new Error('missing polynomial');
  forged.certificate.polynomials.p0[0] = { numerator: '1', denominator: '1' };
  assert.equal(verifyCzzdRationalOutputSymmetryPolynomials(r, forged, 73).status, 'proof-mismatch');
});
