import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileShorTerminalRiskGatedPlan } from '../src/core/qpu/shor-terminal-risk-gated-plan.js';
import { refineShorTerminalSecondOrderRiskGate } from '../src/core/qpu/shor-terminal-second-order-risk-gate.js';
import { verifyShorTerminalSecondOrderRiskGate } from '../src/core/qpu/shor-terminal-second-order-risk-gate-replay.js';
const f = (n: number, d = 1) => ({ numerator: n, denominator: d });
const originalRequest = {
  planning: {
    executionIntent: 'terminal-logical-output' as const,
    requireInternalSingleFaultTolerance: false,
    maxCircuitQubits: 9,
    maxRecoveryCcX: 4,
    maxFaultPatterns: 381,
    maxIntegerBits: 128,
  },
  maxIntegerBits: 1024,
  locationFaultProbabilities: Array.from({ length: 15 }, () => f(1, 1000)),
  maximumLogicalInfidelity: f(81, 10000),
};
test('independent core second-order refinement rejects fabricated budget admission', () => {
  const originalDecision = compileShorTerminalRiskGatedPlan(originalRequest),
    r = {
      originalRequest,
      originalDecision,
      maxDoubleFaultPatterns: 63729,
      doubleFaultAuditMaxIntegerBits: 128,
    },
    p = refineShorTerminalSecondOrderRiskGate(r),
    v = verifyShorTerminalSecondOrderRiskGate(r, p);
  assert.equal(v.status, 'verified-Shor-second-order-risk-gate-decision');
  assert.equal(v.certificate?.budgetExceededEstablished, true);
  const bad = structuredClone(p);
  bad.certificate!.mathematicalPlanAdmitted = true;
  assert.equal(verifyShorTerminalSecondOrderRiskGate(r, bad).status, 'proof-mismatch');
  assert.equal(
    verifyShorTerminalSecondOrderRiskGate({ ...r, maxDoubleFaultPatterns: 63728 }, p).status,
    'proof-mismatch',
  );
});
