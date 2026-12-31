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
import { compileFiniteBinaryPolicyBytecode } from '../src/research/finite-binary-policy-bytecode.js';
import {
  verifyFiniteBinaryPolicyBytecode,
  resolveVerifiedBinaryPolicyBytecode,
} from '../src/research/finite-binary-policy-bytecode-replay.js';
import { compileFiniteBinaryPolicyDeadline } from '../src/research/finite-binary-policy-deadline.js';
import { verifyFiniteBinaryPolicyDeadline } from '../src/research/finite-binary-policy-deadline-replay.js';
test('seeded sparse/full finite lookup programs preserve symbolic unknown count and bytecode interpretation', () => {
  let seed = 771921;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };
  for (let trial = 0; trial < 48; trial++) {
    const inputBitCount = 1 + (rand() % 6),
      words = 2 ** inputBitCount,
      entries: Array<{ record: string; action: string }> = [];
    for (let i = 0; i < words; i++)
      if (rand() % 3 !== 0)
        entries.push({
          record: i.toString(2).padStart(inputBitCount, '0'),
          action: 'action-' + (rand() % 5),
        });
    const policy: FiniteBinaryPolicyDagRequest = {
        inputBitCount,
        entries,
        maximumNodes: 512,
        maximumWork: 100000,
      },
      dag = compileFiniteBinaryPolicyDag(policy);
    assert.ok(dag.certificate);
    assert.equal(
      verifyFiniteBinaryPolicyDag(policy, dag).status,
      'verified-finite-binary-policy-DAG',
    );
    assert.equal(dag.certificate.unknownRecords, String(words - entries.length));
    const req = { policy, maximumEncodedBytes: 100000 },
      bytecode = compileFiniteBinaryPolicyBytecode(req);
    assert.ok(bytecode.certificate);
    assert.equal(
      verifyFiniteBinaryPolicyBytecode(req, bytecode).status,
      'verified-finite-binary-policy-bytecode',
    );
    for (let j = 0; j < 3; j++) {
      const record = (rand() % words).toString(2).padStart(inputBitCount, '0'),
        expected = entries.find((x) => x.record === record)?.action ?? null;
      assert.equal(resolveVerifiedFiniteBinaryPolicyRecord(policy, dag, record).action, expected);
      assert.equal(resolveVerifiedBinaryPolicyBytecode(req, bytecode, record).action, expected);
    }
  }
});
test('full uniform binary policy reduces to terminal and exact bytecode deadline supports BigInt overflow-safe arithmetic', () => {
  const policy: FiniteBinaryPolicyDagRequest = {
      inputBitCount: 3,
      entries: Array.from({ length: 8 }, (_, i) => ({
        record: i.toString(2).padStart(3, '0'),
        action: 'A',
      })),
      maximumNodes: 32,
      maximumWork: 10000,
    },
    dag = compileFiniteBinaryPolicyDag(policy);
  assert.ok(dag.certificate);
  assert.equal(dag.certificate.maximumBitTests, 0);
  assert.equal(dag.certificate.reducedBranchCount, 0);
  assert.equal(dag.certificate.unknownRecords, '0');
  assert.equal(
    verifyFiniteBinaryPolicyDag(policy, dag).status,
    'verified-finite-binary-policy-DAG',
  );
  const req = { policy, maximumEncodedBytes: 1000 },
    b = compileFiniteBinaryPolicyBytecode(req);
  assert.ok(b.certificate);
  const bytes = Buffer.from(b.certificate.programBase64, 'base64'),
    bad = structuredClone(b);
  bad.certificate.programBase64 = Buffer.concat([bytes, Buffer.from([0])]).toString('base64');
  assert.equal(verifyFiniteBinaryPolicyBytecode(req, bad).status, 'proof-mismatch');
  const timing = {
      bytecode: req,
      completeRecordAvailableTick: Number.MAX_SAFE_INTEGER,
      bitTestTicks: 1,
      terminalServiceTicks: Number.MAX_SAFE_INTEGER,
      latestLookupCompleteTick: Number.MAX_SAFE_INTEGER,
    },
    p = compileFiniteBinaryPolicyDeadline(timing);
  assert.equal(p.certificate?.timing.declaredDeadlineMet, false);
  assert.equal(
    p.certificate?.timing.worstCaseLookupCompleteTick,
    String(2n * BigInt(Number.MAX_SAFE_INTEGER)),
  );
  assert.equal(
    verifyFiniteBinaryPolicyDeadline(timing, p).status,
    'verified-finite-binary-policy-deadline',
  );
});
