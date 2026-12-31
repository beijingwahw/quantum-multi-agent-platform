import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compileFiniteBinaryPolicyBytecode,
  type FiniteBinaryPolicyBytecodeRequest,
} from '../src/research/finite-binary-policy-bytecode.js';
import {
  verifyFiniteBinaryPolicyBytecode,
  resolveVerifiedBinaryPolicyBytecode,
} from '../src/research/finite-binary-policy-bytecode-replay.js';
test('portable QPD1 exact byte offset compiler and interpreter preserve all known and unknown words', () => {
  const r: FiniteBinaryPolicyBytecodeRequest = {
      policy: {
        inputBitCount: 3,
        entries: [
          { record: '000', action: 'X:Z' },
          { record: '010', action: 'X:Z' },
          { record: '111', action: 'Y:0' },
        ],
        maximumNodes: 32,
        maximumWork: 10000,
      },
      maximumEncodedBytes: 1024,
    },
    p = compileFiniteBinaryPolicyBytecode(r);
  assert.ok(p.certificate);
  assert.equal(
    p.certificate.encodedBytes,
    Buffer.from(p.certificate.programBase64, 'base64').length,
  );
  assert.equal(
    verifyFiniteBinaryPolicyBytecode(r, p).status,
    'verified-finite-binary-policy-bytecode',
  );
  for (let i = 0; i < 8; i++) {
    const record = i.toString(2).padStart(3, '0'),
      expect = r.policy.entries.find((x) => x.record === record)?.action ?? null;
    assert.equal(resolveVerifiedBinaryPolicyBytecode(r, p, record).action, expect);
  }
  const bad = structuredClone(p);
  const b = Buffer.from(bad.certificate.programBase64, 'base64');
  b[14] = b[14]! ^ 1;
  bad.certificate.programBase64 = b.toString('base64');
  assert.equal(verifyFiniteBinaryPolicyBytecode(r, bad).status, 'proof-mismatch');
  assert.equal(
    compileFiniteBinaryPolicyBytecode({ ...r, maximumEncodedBytes: 14 }).certificate,
    null,
  );
});
