import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileShorTerminalRiskGatedPlan } from '../src/core/qpu/shor-terminal-risk-gated-plan.js';
import { refineShorTerminalSecondOrderRiskGate } from '../src/core/qpu/shor-terminal-second-order-risk-gate.js';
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
test('second-order complete risk evidence resolves former undecided 0.0081 cap as proven exceeded', () => {
  const originalDecision = compileShorTerminalRiskGatedPlan(originalRequest);
  assert.equal(originalDecision.status, 'Shor-terminal-risk-budget-unresolved');
  const p = refineShorTerminalSecondOrderRiskGate({
    originalRequest,
    originalDecision,
    maxDoubleFaultPatterns: 63729,
    doubleFaultAuditMaxIntegerBits: 128,
  });
  assert.equal(p.status, 'certified-Shor-second-order-risk-budget-exceeded');
  assert.equal(p.certificate?.mathematicalPlanAdmitted, false);
  assert.equal(p.certificate?.budgetExceededEstablished, true);
});
