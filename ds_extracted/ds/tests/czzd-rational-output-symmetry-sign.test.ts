import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCzzdRationalOutputSymmetrySign } from '../src/research/czzd-rational-output-symmetry-sign.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('exact unsquared symmetry sign distinguishes opposite-sign branches and refuses unresolved q', () => {
  const r = {
    q: [f(2)],
    p0: [f(-1)],
    p1: [f(1)],
    inputInterval: { left: f(-1), right: f(1) },
    sqrtPrecisionBits: 12,
    maxRationalBits: 1024,
  };
  assert.equal(certifyCzzdRationalOutputSymmetrySign(r).certificate?.sign, 'positive');
  assert.equal(
    certifyCzzdRationalOutputSymmetrySign({ ...r, p0: [f(1)], p1: [f(-1)] }).certificate?.sign,
    'negative',
  );
  assert.equal(
    certifyCzzdRationalOutputSymmetrySign({ ...r, q: [f(1)] }).certificate?.sign,
    'zero',
  );
  assert.equal(
    certifyCzzdRationalOutputSymmetrySign({ ...r, q: [f(0), f(1)] }).status,
    'q-positive-not-certified',
  );
  assert.equal(
    certifyCzzdRationalOutputSymmetrySign({ ...r, p0: [f(0), f(1)], p1: [f(0)] }).status,
    'symmetry-sign-unresolved',
  );
});
