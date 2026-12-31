import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyShorDecodeFirstCoherentFaultAudit } from '../src/research/shor-decode-first-coherent-fault-audit.js';
import { certifyShorCoherentDoubleFaultAudit } from '../src/research/shor-coherent-double-fault-audit.js';
import { certifyShorCoherentSecondOrderRiskEnvelope } from '../src/research/shor-coherent-second-order-risk-envelope.js';
const f = (n: number, d = 1) => ({ numerator: n, denominator: d });
const r = {
  faultAudit: certifyShorDecodeFirstCoherentFaultAudit({
    maxFaultPatterns: 381,
    maxIntegerBits: 128,
  }),
  faultAuditMaxIntegerBits: 128,
  doubleFaultAudit: certifyShorCoherentDoubleFaultAudit({
    maxPairPatterns: 63729,
    maxIntegerBits: 128,
  }),
  doubleFaultAuditMaxIntegerBits: 128,
  maxIntegerBits: 1024,
};
test('complete double-fault evidence closes risk exactly when only two locations may fault', () => {
  const p = certifyShorCoherentSecondOrderRiskEnvelope({
    ...r,
    locationFaultProbabilities: Array.from({ length: 15 }, (_, i) => (i < 2 ? f(1, 2) : f(0))),
  });
  assert.equal(p.status, 'certified-Shor-finite-second-order-risk-envelope');
  assert.deepEqual(p.certificate?.atLeastThreeFaultProbability, {
    numerator: '0',
    denominator: '1',
  });
  assert.deepEqual(p.certificate?.logicalInfidelityLower, p.certificate?.logicalInfidelityUpper);
});
test('double-fault contribution resolves previously straddling 0.0081 risk cap in declared p=0.001 model', () => {
  const p = certifyShorCoherentSecondOrderRiskEnvelope({
    ...r,
    locationFaultProbabilities: Array.from({ length: 15 }, () => f(1, 1000)),
  });
  assert.equal(p.status, 'certified-Shor-finite-second-order-risk-envelope');
  const lo = p.certificate.logicalInfidelityLower,
    hi = p.certificate.logicalInfidelityUpper;
  assert.ok(BigInt(lo.numerator) * 10000n > 81n * BigInt(lo.denominator));
  assert.ok(BigInt(hi.numerator) * 100000n < 811n * BigInt(hi.denominator));
});
