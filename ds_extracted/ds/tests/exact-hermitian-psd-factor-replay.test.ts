import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyExactHermitianPsdFactor } from '../src/research/exact-hermitian-psd-factor.js';
import { verifyExactHermitianPsdFactor } from '../src/research/exact-hermitian-psd-factor-replay.js';
const z = (n: number, d = 1, im = 0) => ({
  realNumerator: n,
  imaginaryNumerator: im,
  denominator: d,
});
test('independent rational complex PSD reconstruction rejects forged diagonal', () => {
  const r = {
      matrix: [
        [z(1), z(0, 1, 1)],
        [z(0, 1, -1), z(1)],
      ],
      maxIntegerBits: 128,
    },
    p = certifyExactHermitianPsdFactor(r);
  assert.equal(verifyExactHermitianPsdFactor(r, p).status, 'verified-exact-Hermitian-PSD-factor');
  const bad = structuredClone(p);
  if (!bad.certificate) throw new Error('missing factor');
  bad.certificate.nonnegativeDiagonal[0] = { numerator: '0', denominator: '1' };
  assert.equal(verifyExactHermitianPsdFactor(r, bad).status, 'proof-mismatch');
});
