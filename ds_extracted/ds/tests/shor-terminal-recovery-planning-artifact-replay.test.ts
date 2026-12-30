import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileShorTerminalRecoveryPlanningArtifact } from '../src/core/qpu/shor-terminal-recovery-planning-artifact.js';
import { verifyShorTerminalRecoveryPlanningArtifact } from '../src/core/qpu/shor-terminal-recovery-planning-artifact-replay.js';
const r = {
  executionIntent: 'terminal-logical-output' as const,
  requireInternalSingleFaultTolerance: false,
  maxCircuitQubits: 9,
  maxRecoveryCcX: 4,
  maxFaultPatterns: 381,
  maxIntegerBits: 128,
};
test('independent core replay validates terminal plan and rejects fabricated resource or continued encoded scope', () => {
  const p = compileShorTerminalRecoveryPlanningArtifact(r),
    v = verifyShorTerminalRecoveryPlanningArtifact(r, p);
  assert.equal(v.status, 'verified-Shor-terminal-recovery-planning-artifact');
  assert.equal(v.certificate?.resources.recoveryCcX, 4);
  const bad = structuredClone(p);
  bad.certificate!.resources.recoveryCcX = 3;
  assert.equal(verifyShorTerminalRecoveryPlanningArtifact(r, bad).status, 'proof-mismatch');
  assert.equal(
    verifyShorTerminalRecoveryPlanningArtifact(
      { ...r, executionIntent: 'continued-encoded-computation' },
      p,
    ).status,
    'proof-mismatch',
  );
});
