import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyGibbsChebyshevPolynomial } from '../src/research/gibbs-chebyshev-certificate.js';
import { verifyGibbsChebyshevPolynomial } from '../src/research/gibbs-chebyshev-certificate-replay.js';
test('independent random-walk recurrence reconstructs certified and degree-bounded Gibbs polynomials', () => {
  const r = {
      tau: { numerator: 1, denominator: 2 },
      tolerance: { numerator: 1, denominator: 20 },
      maxPoissonOrder: 20,
      maxPolynomialDegree: 20,
      maxIntegerBits: 1024,
    },
    p = certifyGibbsChebyshevPolynomial(r);
  assert.equal(verifyGibbsChebyshevPolynomial(r, p).certificate?.polynomialCertified, true);
  if (p.status === 'normalization-order-insufficient')
    throw new Error('Expected finite polynomial proof');
  assert.equal(
    verifyGibbsChebyshevPolynomial(r, { ...p, coefficientL1: { numerator: '1', denominator: '1' } })
      .status,
    'proof-mismatch',
  );
  const small = { ...r, maxPolynomialDegree: 0 };
  assert.equal(
    verifyGibbsChebyshevPolynomial(small, certifyGibbsChebyshevPolynomial(small)).certificate
      ?.polynomialCertified,
    false,
  );
});
