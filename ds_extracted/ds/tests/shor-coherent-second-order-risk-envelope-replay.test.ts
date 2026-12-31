import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyShorDecodeFirstCoherentFaultAudit } from '../src/research/shor-decode-first-coherent-fault-audit.js';
import { certifyShorCoherentDoubleFaultAudit } from '../src/research/shor-coherent-double-fault-audit.js';
import { certifyShorCoherentSecondOrderRiskEnvelope } from '../src/research/shor-coherent-second-order-risk-envelope.js';
import { verifyShorCoherentSecondOrderRiskEnvelope } from '../src/research/shor-coherent-second-order-risk-envelope-replay.js';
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
  locationFaultProbabilities: Array.from({ length: 15 }, (_, i) =>
    i === 0 ? f(1) : i === 1 ? f(1, 3) : i === 4 ? f(1, 7) : f(0),
  ),
};
test('independent second-order location recurrence covers heterogeneous certain-fault fixture and rejects forged loss', () => {
  const p = certifyShorCoherentSecondOrderRiskEnvelope(r),
    v = verifyShorCoherentSecondOrderRiskEnvelope(r, p);
  assert.equal(v.status, 'verified-Shor-finite-second-order-risk-envelope');
  assert.deepEqual(v.certificate?.atLeastThreeFaultProbability, {
    numerator: '1',
    denominator: '21',
  });
  const bad = structuredClone(p);
  bad.certificate!.exactlyTwoFaultLoss.numerator = '0';
  assert.equal(verifyShorCoherentSecondOrderRiskEnvelope(r, bad).status, 'proof-mismatch');
});
