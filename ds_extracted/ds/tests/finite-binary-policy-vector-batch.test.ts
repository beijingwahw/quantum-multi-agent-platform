import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compileFiniteBinaryPolicyVectorBatch,
  type FiniteBinaryPolicyVectorBatchRequest,
} from '../src/research/finite-binary-policy-vector-batch.js';
import { verifyFiniteBinaryPolicyVectorBatch } from '../src/research/finite-binary-policy-vector-batch-replay.js';
test('declared same-bit variable-node gather combines two diverged policy branches without changing outcomes', () => {
  const r: FiniteBinaryPolicyVectorBatchRequest = {
    bytecode: {
      policy: {
        inputBitCount: 3,
        entries: [
          { record: '000', action: 'A' },
          { record: '001', action: 'B' },
          { record: '100', action: 'C' },
          { record: '101', action: 'D' },
        ],
        maximumNodes: 32,
        maximumWork: 10000,
      },
      maximumEncodedBytes: 1024,
    },
    records: ['000', '100'],
    vectorWidth: 2,
    grouping: 'same-node',
    maximumWork: 10000,
  };
  const p = compileFiniteBinaryPolicyVectorBatch(r),
    g = { ...r, grouping: 'same-bit-index-variable-node-gather' as const },
    q = compileFiniteBinaryPolicyVectorBatch(g);
  assert.ok(p.certificate && q.certificate);
  assert.equal(p.certificate.scalarBitTests, 6);
  assert.equal(p.certificate.vectorPackets, 5);
  assert.equal(q.certificate.vectorPackets, 3);
  assert.deepEqual(p.certificate.outcomes, q.certificate.outcomes);
  assert.equal(
    verifyFiniteBinaryPolicyVectorBatch(r, p).status,
    'verified-declared-binary-policy-vector-batch',
  );
  assert.equal(
    verifyFiniteBinaryPolicyVectorBatch(g, q).status,
    'verified-declared-binary-policy-vector-batch',
  );
  const bad = structuredClone(q);
  bad.certificate.packets[0]!.lanes[0]!.targetNodeId = 0;
  assert.equal(verifyFiniteBinaryPolicyVectorBatch(g, bad).status, 'proof-mismatch');
  const unknown = { ...g, records: ['011'] },
    u = compileFiniteBinaryPolicyVectorBatch(unknown);
  assert.equal(u.certificate?.outcomes[0]?.action, null);
  assert.equal(
    verifyFiniteBinaryPolicyVectorBatch(unknown, u).status,
    'verified-declared-binary-policy-vector-batch',
  );
});
