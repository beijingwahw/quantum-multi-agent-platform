import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyAffineEncodingWalshObstruction } from '../src/research/affine-encoding-walsh-obstruction.js';
import { verifyAffineEncodingWalshObstruction } from '../src/research/affine-encoding-walsh-obstruction-replay.js';
const c = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
const x = {
  inputBits: 2,
  targets: [[c(1)], [c(-1)], [c(-1)], [c(1)]],
  maximumEncodingDegree: 1,
  maxRationalBits: 256,
  maxWork: 1000,
};
test('independent additive field encoding cannot exactly implement XOR but declared joint degree-two preparation changes the class', () => {
  const p = certifyAffineEncodingWalshObstruction(x);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.minimumUniformMeanSquaredError, {
    numerator: '1',
    denominator: '1',
  });
  assert.deepEqual(p.certificate.powerByDegree, [
    { numerator: '0', denominator: '1' },
    { numerator: '0', denominator: '1' },
    { numerator: '1', denominator: '1' },
  ]);
  assert.equal(
    verifyAffineEncodingWalshObstruction(x, p, 1000).status,
    'verified-affine-encoding-Walsh-obstruction',
  );
  const joint = { ...x, maximumEncodingDegree: 2 };
  assert.equal(
    certifyAffineEncodingWalshObstruction(joint).certificate?.exactTargetInDegreeClass,
    true,
  );
  const and = { ...x, targets: [[c(0)], [c(0)], [c(0)], [c(1)]] },
    q = certifyAffineEncodingWalshObstruction(and);
  assert.deepEqual(q.certificate?.minimumUniformMeanSquaredError, {
    numerator: '1',
    denominator: '16',
  });
  assert.equal(
    verifyAffineEncodingWalshObstruction(and, q, 1000).status,
    'verified-affine-encoding-Walsh-obstruction',
  );
  const bad = structuredClone(p);
  bad.certificate.coefficients[3]![0] = c(0);
  assert.equal(verifyAffineEncodingWalshObstruction(x, bad, 1000).status, 'proof-mismatch');
  assert.equal(
    verifyAffineEncodingWalshObstruction(x, p, 1).status,
    'independent-Walsh-work-withheld',
  );
});
test('complex vector targets and uniform exact Parseval match independent direct characters', () => {
  const r = {
    inputBits: 3,
    maximumEncodingDegree: 1,
    targets: Array.from({ length: 8 }, (_, i) => [
      c(i & 1 ? 2 : 0, i & 2 ? 3 : 0),
      c(i & 1 && i & 4 ? 2 : 0, 0, 3),
    ]),
    maxRationalBits: 256,
    maxWork: 10000,
  };
  const p = certifyAffineEncodingWalshObstruction(r);
  assert.deepEqual(p.certificate?.minimumUniformMeanSquaredError, {
    numerator: '1',
    denominator: '36',
  });
  assert.equal(
    verifyAffineEncodingWalshObstruction(r, p, 10000).status,
    'verified-affine-encoding-Walsh-obstruction',
  );
});
