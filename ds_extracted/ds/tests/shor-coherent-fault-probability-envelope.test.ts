import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyShorDecodeFirstCoherentFaultAudit } from '../src/research/shor-decode-first-coherent-fault-audit.js';
import { certifyShorCoherentFaultProbabilityEnvelope } from '../src/research/shor-coherent-fault-probability-envelope.js';
const f = (n: number, d = 1) => ({ numerator: n, denominator: d });
const faultAudit = certifyShorDecodeFirstCoherentFaultAudit({
  maxFaultPatterns: 381,
  maxIntegerBits: 128,
});
const r = { faultAudit, faultAuditMaxIntegerBits: 128, maxIntegerBits: 512 };
test('finite independent location risk exact when at most one location has nonzero fault probability', () => {
  const probabilities = Array.from({ length: 15 }, (_, i) => (i === 0 ? f(1, 10) : f(0)));
  const p = certifyShorCoherentFaultProbabilityEnvelope({
    ...r,
    locationFaultProbabilities: probabilities,
  });
  assert.equal(p.status, 'certified-Shor-coherent-finite-risk-envelope');
  assert.deepEqual(p.certificate?.multipleFaultProbability, { numerator: '0', denominator: '1' });
  assert.deepEqual(p.certificate?.logicalInfidelityLower, p.certificate?.logicalInfidelityUpper);
});
test('uniform finite small-p Shor risk remains a strict rigorous interval', () => {
  const p = certifyShorCoherentFaultProbabilityEnvelope({
    ...r,
    locationFaultProbabilities: Array.from({ length: 15 }, () => f(1, 1000)),
  });
  assert.equal(p.status, 'certified-Shor-coherent-finite-risk-envelope');
  assert.notDeepEqual(p.certificate?.logicalInfidelityLower, p.certificate?.logicalInfidelityUpper);
  assert.equal(p.certificate?.hardwareRiskMeasured, false);
});
