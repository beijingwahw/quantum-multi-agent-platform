import assert from 'node:assert/strict';
import { test } from 'node:test';
import { constructCzzdRationalOutputSymmetryPolynomials } from '../src/research/czzd-rational-output-symmetry-polynomials.js';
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
test('actual balanced K polynomial constructs exact q and vanishing symmetry for identity; budget exhaustion withholds', () => {
  const r = {
      cubic: { exactUnitary, outputBasis, maxRationalBits: 1024 },
      maxPolynomialProducts: 100_000,
    },
    p = constructCzzdRationalOutputSymmetryPolynomials(r);
  assert.equal(p.status, 'constructed-exact-rational-output-symmetry-polynomials');
  assert.deepEqual(p.certificate?.polynomials.q, [
    { numerator: '1', denominator: '1' },
    { numerator: '0', denominator: '1' },
    { numerator: '2', denominator: '1' },
    { numerator: '0', denominator: '1' },
    { numerator: '1', denominator: '1' },
  ]);
  assert.deepEqual(p.certificate?.polynomials.p0, [{ numerator: '0', denominator: '1' }]);
  assert.deepEqual(p.certificate?.polynomials.p1, [{ numerator: '0', denominator: '1' }]);
  assert.equal(
    constructCzzdRationalOutputSymmetryPolynomials({ ...r, maxPolynomialProducts: 1 }).status,
    'polynomial-product-budget-exhausted',
  );
});
