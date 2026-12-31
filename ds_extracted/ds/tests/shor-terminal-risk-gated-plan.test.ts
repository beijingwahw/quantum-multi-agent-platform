import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileShorTerminalRiskGatedPlan } from '../src/core/qpu/shor-terminal-risk-gated-plan.js';
const f = (n: number, d = 1) => ({ numerator: n, denominator: d });
const planning = {
  executionIntent: 'terminal-logical-output' as const,
  requireInternalSingleFaultTolerance: false,
  maxCircuitQubits: 9,
  maxRecoveryCcX: 4,
  maxFaultPatterns: 381,
  maxIntegerBits: 128,
};
const r = {
  planning,
  maxIntegerBits: 512,
  locationFaultProbabilities: Array.from({ length: 15 }, () => f(1, 1000)),
};
test('finite risk gate distinguishes admitted, excluded and unresolved terminal recovery', () => {
  assert.equal(
    compileShorTerminalRiskGatedPlan({ ...r, maximumLogicalInfidelity: f(1, 100) }).status,
    'certified-Shor-terminal-risk-budget-admitted',
  );
  assert.equal(
    compileShorTerminalRiskGatedPlan({ ...r, maximumLogicalInfidelity: f(1, 1000) }).status,
    'certified-Shor-terminal-risk-budget-exceeded',
  );
  const p = compileShorTerminalRiskGatedPlan({ ...r, maximumLogicalInfidelity: f(81, 10000) });
  assert.equal(p.status, 'Shor-terminal-risk-budget-unresolved');
  assert.equal(p.certificate?.mathematicalPlanAdmitted, false);
});
