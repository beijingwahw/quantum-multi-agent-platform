import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyComplexDephasingComplementaryDual } from '../src/research/complex-dephasing-complementary-dual.js';
const z = (n: number, d = 1, im = 0) => ({
  realNumerator: n,
  imaginaryNumerator: im,
  denominator: d,
});
test('exact complementary dual avoids dyadic precision loss for a non-dyadic complex rank-one cell', () => {
  const B = [
      [z(1, 3), z(0, 3, 1)],
      [z(0, 3, -1), z(1, 3)],
    ],
    X = [
      [z(1), z(0, 1, 1)],
      [z(0, 1, -1), z(1)],
    ];
  const p = certifyComplexDephasingComplementaryDual({
    weightedCorrelation: B,
    primalCorrelation: X,
    maxIntegerBits: 128,
  });
  assert.equal(p.status, 'certified-exact-complementary-complex-dephasing-dual');
  assert.deepEqual(p.certificate?.dualDiagonal, [
    { numerator: '2', denominator: '3' },
    { numerator: '2', denominator: '3' },
  ]);
  assert.deepEqual(p.certificate?.exactOptimum, { numerator: '1', denominator: '3' });
});
test('nonoptimal primal cannot be admitted via a nonzero product or indefinite dual', () => {
  const B = [
    [z(1, 3), z(0, 3, 1)],
    [z(0, 3, -1), z(1, 3)],
  ];
  const I = [
    [z(1), z(0)],
    [z(0), z(1)],
  ];
  assert.equal(
    certifyComplexDephasingComplementaryDual({
      weightedCorrelation: B,
      primalCorrelation: I,
      maxIntegerBits: 128,
    }).status,
    'complementary-dual-product-nonzero',
  );
  const wrong = [
    [z(1), z(0, 1, -1)],
    [z(0, 1, 1), z(1)],
  ];
  assert.equal(
    certifyComplexDephasingComplementaryDual({
      weightedCorrelation: B,
      primalCorrelation: wrong,
      maxIntegerBits: 128,
    }).status,
    'complementary-dual-PSD-admission-withheld',
  );
});
