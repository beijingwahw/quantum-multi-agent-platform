import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyExactBlockEncodingNormBound } from '../src/research/exact-block-encoding-norm-bound.js';
import { verifyExactBlockEncodingNormBound } from '../src/research/exact-block-encoding-norm-bound-replay.js';
const z = (n: number, d = 1, im = 0) => ({
  realNumerator: n,
  imaginaryNumerator: im,
  denominator: d,
});
test('independent exact Gram factor replay rejects fabricated nonnegative diagonal', () => {
  const r = {
      matrix: [
        [z(1, 2), z(0, 2, 1)],
        [z(0), z(1, 2)],
      ],
      normalization: { numerator: '1', denominator: '1' },
      maxIntegerBits: 128,
    },
    p = certifyExactBlockEncodingNormBound(r),
    q = verifyExactBlockEncodingNormBound(r, p);
  assert.equal(q.status, 'verified-exact-block-encoding-norm-bound');
  const bad = structuredClone(p);
  if (!bad.certificate) throw new Error('missing proof');
  bad.certificate.nonnegativeDiagonal[0] = { numerator: '0', denominator: '1' };
  assert.equal(verifyExactBlockEncodingNormBound(r, bad).status, 'proof-mismatch');
});
