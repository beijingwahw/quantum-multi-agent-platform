import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteAffineParityResourceBound } from '../src/research/finite-affine-parity-resource-bound.js';
const z = (n: number) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: 1 });
test('common three-bit independent encoding supports rank four and leaves half mean normalized parity error', () => {
  const r = {
    inputBits: 3,
    maxWords: 8,
    maxIntegerBits: 128,
    encodingRows: Array.from({ length: 8 }, (_, k) =>
      Array.from({ length: 3 }, (_, j) => z((k >> j) & 1)),
    ),
  };
  const p = certifyFiniteAffineParityResourceBound(r);
  assert.equal(p.status, 'certified-finite-affine-parity-resource-bound');
  assert.equal(p.certificate?.affineRank, 4);
  assert.deepEqual(p.certificate?.meanMinimumSquaredError, { numerator: '1', denominator: '2' });
  assert.equal(p.certificate?.minimumCoordinatesForUniversalExactAffineCode, 7);
  assert.equal(p.certificate?.allParitiesExactlyRepresentable, false);
});
test('one code coordinate per nonconstant parity reaches exact necessary dimension count', () => {
  const r = {
    inputBits: 2,
    maxWords: 4,
    maxIntegerBits: 128,
    encodingRows: Array.from({ length: 4 }, (_, k) =>
      [1, 2, 3].map((mask) => z(((k & mask).toString(2).split('1').length - 1) % 2 ? -1 : 1)),
    ),
  };
  const p = certifyFiniteAffineParityResourceBound(r);
  assert.equal(p.certificate?.affineRank, 4);
  assert.equal(p.certificate?.allParitiesExactlyRepresentable, true);
});
