import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitCommonAffineEncodingWeightedLeastSquares } from '../src/research/common-affine-encoding-weighted-least-squares.js';
import { verifyCommonAffineEncodingWeightedLeastSquares } from '../src/research/common-affine-encoding-weighted-least-squares-replay.js';
const c = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
const f = (numerator: number, denominator: number) => ({ numerator, denominator });
const r = {
  model: {
    wordCount: 4,
    inputEncoding: [
      [c(0), c(0)],
      [c(1), c(0)],
      [c(0), c(1)],
      [c(1), c(1)],
    ],
    targets: [[c(1)], [c(-1)], [c(-1)], [c(1)]],
    maxRationalBits: 1024,
    maxWork: 100000,
  },
  positiveWordWeights: [f(1, 2), f(1, 6), f(1, 6), f(1, 6)],
  maximumWeightedMSEByTarget: [f(4, 5)],
  maxIndependentRankWork: 100000,
  maxLeastSquaresWork: 100000,
};
test('actual common additive affine weighted XOR fit has independent exact optimum 4/5 and meets only exact cap', () => {
  const p = fitCommonAffineEncodingWeightedLeastSquares(r);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.fits[0]!.minimumWeightedMSE, { numerator: '4', denominator: '5' });
  assert.equal(p.certificate.allDeclaredMSECapsMet, true);
  assert.deepEqual(p.certificate.fits[0]!.predictions, [
    { realNumerator: '3', imaginaryNumerator: '0', denominator: '5' },
    { realNumerator: '1', imaginaryNumerator: '0', denominator: '5' },
    { realNumerator: '1', imaginaryNumerator: '0', denominator: '5' },
    { realNumerator: '-1', imaginaryNumerator: '0', denominator: '5' },
  ]);
  assert.equal(
    verifyCommonAffineEncodingWeightedLeastSquares(r, p, 100000).status,
    'verified-weighted-common-affine-least-squares',
  );
  const bad = structuredClone(p);
  bad.certificate.fits[0]!.coefficients[0] = c(1);
  assert.equal(
    verifyCommonAffineEncodingWeightedLeastSquares(r, bad, 100000).status,
    'proof-mismatch',
  );
  const q = { ...r, maximumWeightedMSEByTarget: [f(79, 100)] };
  assert.equal(
    fitCommonAffineEncodingWeightedLeastSquares(q).certificate?.allDeclaredMSECapsMet,
    false,
  );
  assert.equal(
    verifyCommonAffineEncodingWeightedLeastSquares(r, p, 1).status,
    'independent-weighted-fit-work-withheld',
  );
});
test('positive weights are required and complex target coordinates still satisfy exact normal residual', () => {
  const q = {
    ...r,
    model: {
      ...r.model,
      targets: r.model.targets.map((row) => row.map((z) => c(z.realNumerator, z.realNumerator))),
    },
  };
  const p = fitCommonAffineEncodingWeightedLeastSquares(q);
  assert.deepEqual(p.certificate?.fits[0]!.minimumWeightedMSE, {
    numerator: '8',
    denominator: '5',
  });
  assert.equal(
    verifyCommonAffineEncodingWeightedLeastSquares(q, p, 100000).status,
    'verified-weighted-common-affine-least-squares',
  );
  assert.throws(
    () =>
      fitCommonAffineEncodingWeightedLeastSquares({
        ...r,
        positiveWordWeights: [f(0, 1), f(1, 3), f(1, 3), f(1, 3)],
      }),
    /strictly positive/,
  );
});
