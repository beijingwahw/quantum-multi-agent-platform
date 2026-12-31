import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compileFiniteBinaryPolicyDeadline,
  type FiniteBinaryPolicyDeadlineRequest,
} from '../src/research/finite-binary-policy-deadline.js';
import {
  verifyFiniteBinaryPolicyDeadline,
  resolveVerifiedBinaryPolicyDeadlineRecord,
} from '../src/research/finite-binary-policy-deadline-replay.js';
test('portable binary policy deadline generic exact bytecode depth and read-only lookup independent of domain', () => {
  const r: FiniteBinaryPolicyDeadlineRequest = {
    bytecode: {
      policy: {
        inputBitCount: 2,
        entries: [{ record: '00', action: 'A' }],
        maximumNodes: 32,
        maximumWork: 10000,
      },
      maximumEncodedBytes: 1024,
    },
    completeRecordAvailableTick: 5,
    bitTestTicks: 3,
    terminalServiceTicks: 1,
    latestLookupCompleteTick: 12,
  };
  const p = compileFiniteBinaryPolicyDeadline(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.timing.worstCaseBitTests, 2);
  assert.equal(p.certificate.timing.worstCaseLookupCompleteTick, '12');
  assert.equal(p.certificate.timing.declaredDeadlineMet, true);
  assert.equal(
    verifyFiniteBinaryPolicyDeadline(r, p).status,
    'verified-finite-binary-policy-deadline',
  );
  assert.equal(resolveVerifiedBinaryPolicyDeadlineRecord(r, p, '00').action, 'A');
  assert.equal(
    resolveVerifiedBinaryPolicyDeadlineRecord(r, p, '01').status,
    'unknown-record-withheld',
  );
  const late = { ...r, latestLookupCompleteTick: 11 },
    q = compileFiniteBinaryPolicyDeadline(late);
  assert.equal(
    resolveVerifiedBinaryPolicyDeadlineRecord(late, q, '00').status,
    'declared-worst-case-lookup-deadline-withheld',
  );
});
