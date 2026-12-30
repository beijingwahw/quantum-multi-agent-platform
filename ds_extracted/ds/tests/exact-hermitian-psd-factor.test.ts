import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyExactHermitianPsdFactor } from '../src/research/exact-hermitian-psd-factor.js';
const z = (n: number, d = 1, im = 0) => ({
  realNumerator: n,
  imaginaryNumerator: im,
  denominator: d,
});
test('exact Hermitian PSD factor handles complex rank one and rejects zero pivot with nonzero column', () => {
  const p = certifyExactHermitianPsdFactor({
    matrix: [
      [z(1), z(0, 1, 1)],
      [z(0, 1, -1), z(1)],
    ],
    maxIntegerBits: 128,
  });
  assert.equal(p.status, 'certified-exact-Hermitian-PSD-factor');
  assert.equal(p.certificate?.rank, 1);
  assert.equal(
    certifyExactHermitianPsdFactor({
      matrix: [
        [z(0), z(1)],
        [z(1), z(0)],
      ],
      maxIntegerBits: 128,
    }).status,
    'matrix-not-positive-semidefinite',
  );
});
