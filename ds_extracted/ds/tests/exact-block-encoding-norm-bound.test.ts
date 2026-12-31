import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyExactBlockEncodingNormBound } from '../src/research/exact-block-encoding-norm-bound.js';
const z = (n: number, d = 1, im = 0) => ({
  realNumerator: n,
  imaginaryNumerator: im,
  denominator: d,
});
test('exact PSD norm certificate proves complex unitary normalization without Frobenius overestimation', () => {
  const r = {
      matrix: [
        [z(0), z(0, 1, 1)],
        [z(0, 1, -1), z(0)],
      ],
      normalization: { numerator: '1', denominator: '1' },
      maxIntegerBits: 128,
    },
    p = certifyExactBlockEncodingNormBound(r);
  assert.equal(p.status, 'certified-exact-block-encoding-norm-bound');
  assert.deepEqual(p.certificate?.nonnegativeDiagonal, [
    { numerator: '0', denominator: '1' },
    { numerator: '0', denominator: '1' },
  ]);
  assert.equal(p.certificate?.blockEncodingCircuitConstructed, false);
  assert.equal(
    certifyExactBlockEncodingNormBound({
      ...r,
      normalization: { numerator: '1', denominator: '2' },
    }).status,
    'certified-normalization-not-sufficient',
  );
});
test('zero pivot with nonzero Schur column rejects insufficient normalization', () => {
  const p = certifyExactBlockEncodingNormBound({
    matrix: [[z(1), z(1, 2)]],
    normalization: { numerator: '1', denominator: '1' },
    maxIntegerBits: 128,
  });
  assert.equal(p.status, 'certified-normalization-not-sufficient');
  assert.equal(p.obstruction?.kind, 'zero-pivot-nonzero-column');
});
