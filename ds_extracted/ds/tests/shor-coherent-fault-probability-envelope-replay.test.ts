import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyShorDecodeFirstCoherentFaultAudit } from '../src/research/shor-decode-first-coherent-fault-audit.js';
import { certifyShorCoherentFaultProbabilityEnvelope } from '../src/research/shor-coherent-fault-probability-envelope.js';
import { verifyShorCoherentFaultProbabilityEnvelope } from '../src/research/shor-coherent-fault-probability-envelope-replay.js';
const f = (n: number, d = 1) => ({ numerator: n, denominator: d });
const faultAudit = certifyShorDecodeFirstCoherentFaultAudit({
  maxFaultPatterns: 381,
  maxIntegerBits: 128,
});
const r = {
  faultAudit,
  faultAuditMaxIntegerBits: 128,
  maxIntegerBits: 512,
  locationFaultProbabilities: Array.from({ length: 15 }, (_, i) =>
    i === 0 ? f(1) : i === 1 ? f(1, 2) : f(0),
  ),
};
test('independent finite risk recurrence handles certain fault and rejects false exact-risk claim', () => {
  const p = certifyShorCoherentFaultProbabilityEnvelope(r),
    v = verifyShorCoherentFaultProbabilityEnvelope(r, p);
  assert.equal(v.status, 'verified-Shor-coherent-finite-risk-envelope');
  assert.deepEqual(v.certificate?.multipleFaultProbability, { numerator: '1', denominator: '2' });
  const bad = structuredClone(p);
  bad.certificate!.logicalInfidelityUpper = { ...bad.certificate!.logicalInfidelityLower };
  assert.equal(verifyShorCoherentFaultProbabilityEnvelope(r, bad).status, 'proof-mismatch');
});
