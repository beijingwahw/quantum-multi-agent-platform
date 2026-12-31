import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compileFiniteBinaryPolicyDag,
  type FiniteBinaryPolicyDagRequest,
} from '../src/research/finite-binary-policy-dag.js';
import {
  verifyFiniteBinaryPolicyDag,
  resolveVerifiedFiniteBinaryPolicyRecord,
} from '../src/research/finite-binary-policy-dag-replay.js';
test('sparse exact fixed-bit-order DAG merges shared suffixes and verifies all 2^n words symbolically', () => {
  const r: FiniteBinaryPolicyDagRequest = {
    inputBitCount: 4,
    entries: [
      { record: '0000', action: 'A' },
      { record: '0100', action: 'A' },
      { record: '1000', action: 'A' },
      { record: '1100', action: 'A' },
      { record: '1111', action: 'B' },
    ],
    maximumNodes: 32,
    maximumWork: 10000,
  };
  const p = compileFiniteBinaryPolicyDag(r);
  assert.ok(p.certificate);
  assert.ok(p.certificate.reducedBranchCount < p.certificate.unsharedBranchCount);
  assert.equal(p.certificate.unknownRecords, '11');
  assert.equal(verifyFiniteBinaryPolicyDag(r, p).status, 'verified-finite-binary-policy-DAG');
  for (let word = 0; word < 16; word++) {
    const record = word.toString(2).padStart(4, '0'),
      expect = r.entries.find((x) => x.record === record)?.action ?? null;
    assert.equal(resolveVerifiedFiniteBinaryPolicyRecord(r, p, record).action, expect);
  }
  const q = structuredClone(p);
  q.certificate.unknownRecords = '0';
  assert.equal(verifyFiniteBinaryPolicyDag(r, q).status, 'proof-mismatch');
  const empty = compileFiniteBinaryPolicyDag({ ...r, entries: [] });
  assert.equal(empty.certificate?.unknownRecords, '16');
  assert.equal(
    verifyFiniteBinaryPolicyDag({ ...r, entries: [] }, empty).status,
    'verified-finite-binary-policy-DAG',
  );
});
