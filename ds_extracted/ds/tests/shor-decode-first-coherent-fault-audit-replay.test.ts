import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyShorDecodeFirstCoherentFaultAudit } from '../src/research/shor-decode-first-coherent-fault-audit.js';
import { verifyShorDecodeFirstCoherentFaultAudit } from '../src/research/shor-decode-first-coherent-fault-audit-replay.js';
test('independent sparse-path Bell replay reproduces 208 raw failures and exact first-order coefficient 856/105', () => {
  const r = { maxFaultPatterns: 381, maxIntegerBits: 128 },
    p = certifyShorDecodeFirstCoherentFaultAudit(r),
    v = verifyShorDecodeFirstCoherentFaultAudit(r, p);
  assert.equal(v.status, 'verified-Shor-coherent-terminal-fault-audit');
  assert.equal(v.certificate?.rawLogicalFailureCount, 208);
  assert.deepEqual(v.certificate?.firstOrderUniformLocationFaultCoefficient, {
    numerator: '856',
    denominator: '105',
  });
  const bad = structuredClone(p);
  bad.certificate!.recoveryFaultRows[0]!.patterns[0]!.entanglementFidelity.numerator = '3';
  assert.equal(verifyShorDecodeFirstCoherentFaultAudit(r, bad).status, 'proof-mismatch');
  const bad2 = structuredClone(p);
  bad2.certificate!.rawLogicalFailureCount--;
  assert.equal(verifyShorDecodeFirstCoherentFaultAudit(r, bad2).status, 'proof-mismatch');
});
