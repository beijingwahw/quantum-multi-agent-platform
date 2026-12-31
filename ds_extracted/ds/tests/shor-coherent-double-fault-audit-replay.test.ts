import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyShorCoherentDoubleFaultAudit } from '../src/research/shor-coherent-double-fault-audit.js';
import { verifyShorCoherentDoubleFaultAudit } from '../src/research/shor-coherent-double-fault-audit-replay.js';
test('separate logical branches independently replay all 63729 pair faults and exact conditional coefficient', () => {
  const r = { maxPairPatterns: 63729, maxIntegerBits: 128 },
    p = certifyShorCoherentDoubleFaultAudit(r),
    v = verifyShorCoherentDoubleFaultAudit(r, p);
  assert.equal(v.status, 'verified-Shor-coherent-double-fault-audit');
  assert.equal(v.certificate?.rawLogicalFailureCount, 42726);
  assert.deepEqual(v.certificate?.sumPairConditionalInfidelities, {
    numerator: '109618',
    denominator: '1575',
  });
  const bad = structuredClone(p);
  bad.certificate!.pairRows[0]!.patternOverlapDigest = '0';
  assert.equal(verifyShorCoherentDoubleFaultAudit(r, bad).status, 'proof-mismatch');
});
