import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyComplexDephasingComplementaryDual } from '../src/research/complex-dephasing-complementary-dual.js';
import { verifyComplexDephasingComplementaryDual } from '../src/research/complex-dephasing-complementary-dual-replay.js';
const z = (n: number, d = 1, im = 0) => ({
  realNumerator: n,
  imaginaryNumerator: im,
  denominator: d,
});
const r = {
  weightedCorrelation: [
    [z(1, 3), z(0, 3, 1)],
    [z(0, 3, -1), z(1, 3)],
  ],
  primalCorrelation: [
    [z(1), z(0, 1, 1)],
    [z(0, 1, -1), z(1)],
  ],
  maxIntegerBits: 128,
};
test('independent Hermitian inner-product replay closes forced non-dyadic dual', () => {
  const p = certifyComplexDephasingComplementaryDual(r),
    v = verifyComplexDephasingComplementaryDual(r, p);
  assert.equal(v.status, 'verified-exact-complementary-complex-dephasing-dual');
  assert.deepEqual(v.certificate?.exactOptimum, { numerator: '1', denominator: '3' });
  const bad = structuredClone(p);
  bad.certificate!.dualDiagonal[0]!.numerator = '3';
  assert.equal(verifyComplexDephasingComplementaryDual(r, bad).status, 'proof-mismatch');
  assert.equal(
    verifyComplexDephasingComplementaryDual(
      {
        ...r,
        weightedCorrelation: [
          [z(1, 3), z(0, 3, -1)],
          [z(0, 3, 1), z(1, 3)],
        ],
      },
      p,
    ).status,
    'proof-mismatch',
  );
});
