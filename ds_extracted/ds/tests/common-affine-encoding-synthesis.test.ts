import assert from 'node:assert/strict';
import { test } from 'node:test';
import { synthesizeCommonAffineEncoding } from '../src/research/common-affine-encoding-synthesis.js';
import { verifyCommonAffineEncodingSynthesis } from '../src/research/common-affine-encoding-synthesis-replay.js';
const c = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
const r = {
  wordCount: 4,
  inputEncoding: [
    [c(0), c(0)],
    [c(1), c(0)],
    [c(0), c(1)],
    [c(1), c(1)],
  ],
  targets: [
    [c(1), c(1)],
    [c(-1), c(-1)],
    [c(1), c(-1)],
    [c(-1), c(1)],
  ],
  maxRationalBits: 1024,
  maxWork: 100000,
};
test('common additive encoding ranks three and certifies individual parity but not joint parity', () => {
  const p = synthesizeCommonAffineEncoding(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.sourceRank, 3);
  assert.deepEqual(
    p.certificate.targetProofs.map((x) => x.status),
    ['exact-affine-synthesis', 'outside-original-affine-span'],
  );
  assert.equal(p.certificate.completeWordCubeParityFamilyRequiredAugmentedRank, 4);
  assert.equal(
    verifyCommonAffineEncodingSynthesis(r, p, 100000).status,
    'verified-common-affine-encoding-synthesis',
  );
  const bad = structuredClone(p);
  bad.certificate.sourceBasisCoefficients[1]![0] = c(2);
  assert.equal(verifyCommonAffineEncodingSynthesis(r, bad, 100000).status, 'proof-mismatch');
  assert.equal(
    verifyCommonAffineEncodingSynthesis(r, p, 1).status,
    'independent-common-affine-work-withheld',
  );
  const joint = {
      ...r,
      inputEncoding: r.inputEncoding.map((row, i) => [...row, c(i === 3 ? 1 : 0)]),
    },
    q = synthesizeCommonAffineEncoding(joint);
  assert.equal(q.certificate?.sourceRank, 4);
  assert.equal(q.certificate?.allTargetsSynthesizable, true);
  assert.equal(
    verifyCommonAffineEncodingSynthesis(joint, q, 100000).status,
    'verified-common-affine-encoding-synthesis',
  );
});
test('complex rational source basis with dependent feature reconstructs real and imaginary output coordinates', () => {
  const q = {
    wordCount: 3,
    inputEncoding: [
      [c(0), c(0)],
      [c(1, 1), c(2, 2)],
      [c(2, 2), c(4, 4)],
    ],
    targets: [[c(1)], [c(1, 2)], [c(1, 4)]],
    maxRationalBits: 1024,
    maxWork: 100000,
  };
  const p = synthesizeCommonAffineEncoding(q);
  assert.equal(p.certificate?.sourceRank, 2);
  assert.equal(p.certificate?.allTargetsSynthesizable, true);
  assert.equal(
    verifyCommonAffineEncodingSynthesis(q, p, 100000).status,
    'verified-common-affine-encoding-synthesis',
  );
});
