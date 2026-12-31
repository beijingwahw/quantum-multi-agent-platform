import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteAffineParityResourceBound } from '../src/research/finite-affine-parity-resource-bound.js';
import { verifyFiniteAffineParityResourceBound } from '../src/research/finite-affine-parity-resource-bound-replay.js';
const z = (n: number, im = 0) => ({ realNumerator: n, imaginaryNumerator: im, denominator: 1 });
test('independent affine rank and orthogonal span verification rejects fictitious parity features', () => {
  const r = {
    inputBits: 2,
    maxWords: 4,
    maxIntegerBits: 128,
    encodingRows: [
      [z(0), z(0)],
      [z(0, 1), z(0)],
      [z(0), z(1)],
      [z(0, 1), z(1)],
    ],
  };
  const p = certifyFiniteAffineParityResourceBound(r),
    v = verifyFiniteAffineParityResourceBound(r, p);
  assert.equal(v.status, 'verified-finite-affine-parity-resource-bound');
  assert.equal(v.certificate?.affineRank, 3);
  assert.deepEqual(v.certificate?.meanMinimumSquaredError, { numerator: '1', denominator: '4' });
  const bad = structuredClone(p);
  bad.certificate!.orthogonalBasis[1]![0] = z(99);
  assert.equal(verifyFiniteAffineParityResourceBound(r, bad).status, 'proof-mismatch');
});
