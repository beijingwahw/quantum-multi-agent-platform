import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditAffineEncodingNetwork } from '../src/research/affine-encoding-network-audit.js';
import { verifyAffineEncodingNetworkAudit } from '../src/research/affine-encoding-network-audit-replay.js';
const c = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
const r = {
  target: {
    inputBits: 2,
    targets: [[c(1)], [c(-1)], [c(-1)], [c(1)]],
    maximumEncodingDegree: 1,
    maxRationalBits: 256,
    maxWork: 1000,
  },
  inputEncoding: [
    [c(0), c(0)],
    [c(1), c(0)],
    [c(0), c(1)],
    [c(1), c(1)],
  ],
  matrix: [[c(0), c(0)]],
  offset: [c(0)],
  maximumAggregateWork: 1000,
  maximumIndependentWork: 1000,
};
test('actual declared affine field network meets XOR minimum MSE only as approximation; hidden joint preparation is refused', () => {
  const p = auditAffineEncodingNetwork(r);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.uniformMeanSquaredError, { numerator: '1', denominator: '1' });
  assert.deepEqual(p.certificate.excessOverDegreeClassOptimum, {
    numerator: '0',
    denominator: '1',
  });
  assert.equal(
    verifyAffineEncodingNetworkAudit(r, p).status,
    'verified-declared-affine-network-error-audit',
  );
  const bad = structuredClone(p);
  bad.certificate.outputs[0]![0] = c(1);
  assert.equal(verifyAffineEncodingNetworkAudit(r, bad).status, 'proof-mismatch');
  const hidden = { ...r, inputEncoding: r.target.targets, matrix: [[c(1)]] };
  assert.equal(
    auditAffineEncodingNetwork(hidden).status,
    'declared-input-encoding-degree-violated',
  );
  const allowed = { ...hidden, target: { ...r.target, maximumEncodingDegree: 2 } };
  assert.deepEqual(auditAffineEncodingNetwork(allowed).certificate?.uniformMeanSquaredError, {
    numerator: '0',
    denominator: '1',
  });
  assert.equal(
    auditAffineEncodingNetwork({ ...r, maximumIndependentWork: 1 }).status,
    'aggregate-affine-audit-work-withheld',
  );
});
test('fixed complex field matrix and offset are independently replayed, not just target lower bound', () => {
  const q = { ...r, matrix: [[c(1, 1), c(1, -1)]], offset: [c(-1)] };
  const p = auditAffineEncodingNetwork(q);
  assert.ok(p.certificate);
  assert.equal(
    verifyAffineEncodingNetworkAudit(q, p).status,
    'verified-declared-affine-network-error-audit',
  );
  assert.equal(
    verifyAffineEncodingNetworkAudit({ ...q, offset: [c(0)] }, p).status,
    'proof-mismatch',
  );
});
