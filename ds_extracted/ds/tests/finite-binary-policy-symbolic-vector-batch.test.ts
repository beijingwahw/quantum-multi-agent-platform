import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compileFiniteBinaryPolicySymbolicVectorBatch,
  type FiniteBinaryPolicySymbolicVectorBatchRequest,
} from '../src/research/finite-binary-policy-symbolic-vector-batch.js';
import { verifyFiniteBinaryPolicySymbolicVectorBatch } from '../src/research/finite-binary-policy-symbolic-vector-batch-replay.js';
import { compileFiniteBinaryPolicyVectorBatch } from '../src/research/finite-binary-policy-vector-batch.js';
test('symbolic record multiplicities match materialized small packets and preserve trillion-shot counts without unrolling', () => {
  const r: FiniteBinaryPolicySymbolicVectorBatchRequest = {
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
    recordMultiplicities: [
      { record: '000', multiplicity: 3 },
      { record: '100', multiplicity: 2 },
      { record: '011', multiplicity: 1 },
    ],
    vectorWidth: 2,
    grouping: 'same-bit-index-variable-node-gather',
    maximumCountBits: 64,
    maximumWork: 10000,
  };
  const p = compileFiniteBinaryPolicySymbolicVectorBatch(r),
    expanded = compileFiniteBinaryPolicyVectorBatch({
      bytecode: r.bytecode,
      records: ['000', '000', '000', '100', '100', '011'],
      vectorWidth: r.vectorWidth,
      grouping: r.grouping,
      maximumWork: r.maximumWork,
    });
  assert.ok(p.certificate && expanded.certificate);
  assert.equal(p.certificate.vectorPackets, String(expanded.certificate.vectorPackets));
  assert.equal(p.certificate.scalarBitTests, String(expanded.certificate.scalarBitTests));
  assert.equal(
    verifyFiniteBinaryPolicySymbolicVectorBatch(r, p).status,
    'verified-declared-binary-policy-symbolic-vector-batch',
  );
  const huge = {
      ...r,
      recordMultiplicities: [
        { record: '000', multiplicity: '1000000000001' },
        { record: '100', multiplicity: '1000000000001' },
      ],
    },
    q = compileFiniteBinaryPolicySymbolicVectorBatch(huge);
  assert.ok(q.certificate);
  assert.equal(q.certificate.totalRecords, '2000000000002');
  assert.equal(q.certificate.scalarBitTests, '6000000000006');
  assert.equal(q.certificate.expandedRecordPopulationMaterialized, false);
  assert.equal(
    verifyFiniteBinaryPolicySymbolicVectorBatch(huge, q).status,
    'verified-declared-binary-policy-symbolic-vector-batch',
  );
  const bad = structuredClone(q);
  bad.certificate.vectorPackets = '0';
  assert.equal(verifyFiniteBinaryPolicySymbolicVectorBatch(huge, bad).status, 'proof-mismatch');
});
