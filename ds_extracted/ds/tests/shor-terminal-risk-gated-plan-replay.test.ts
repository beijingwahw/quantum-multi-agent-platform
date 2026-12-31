import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileShorTerminalRiskGatedPlan } from '../src/core/qpu/shor-terminal-risk-gated-plan.js';
import { verifyShorTerminalRiskGatedPlan } from '../src/core/qpu/shor-terminal-risk-gated-plan-replay.js';
const f = (n: number, d = 1) => ({ numerator: n, denominator: d });
const r = {
  planning: {
    executionIntent: 'terminal-logical-output' as const,
    requireInternalSingleFaultTolerance: false,
    maxCircuitQubits: 9,
    maxRecoveryCcX: 4,
    maxFaultPatterns: 381,
    maxIntegerBits: 128,
  },
  maxIntegerBits: 512,
  locationFaultProbabilities: Array.from({ length: 15 }, () => f(1, 1000)),
  maximumLogicalInfidelity: f(81, 10000),
};
test('independent core replay respects unresolved finite-risk interval instead of claiming budget met', () => {
  const p = compileShorTerminalRiskGatedPlan(r),
    v = verifyShorTerminalRiskGatedPlan(r, p);
  assert.equal(v.status, 'verified-Shor-terminal-risk-gate-decision');
  assert.equal(v.certificate?.mathematicalPlanAdmitted, false);
  assert.equal(v.certificate?.budgetExceededEstablished, false);
  assert.equal(
    verifyShorTerminalRiskGatedPlan({ ...r, maximumLogicalInfidelity: f(1, 100) }, p).status,
    'proof-mismatch',
  );
  const bad = structuredClone(p);
  bad.certificate!.mathematicalPlanAdmitted = true;
  assert.equal(verifyShorTerminalRiskGatedPlan(r, bad).status, 'proof-mismatch');
});
