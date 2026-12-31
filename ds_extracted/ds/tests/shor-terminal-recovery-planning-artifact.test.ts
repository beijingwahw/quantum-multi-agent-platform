import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileShorTerminalRecoveryPlanningArtifact } from '../src/core/qpu/shor-terminal-recovery-planning-artifact.js';
const r = {
  executionIntent: 'terminal-logical-output' as const,
  requireInternalSingleFaultTolerance: false,
  maxCircuitQubits: 9,
  maxRecoveryCcX: 4,
  maxFaultPatterns: 381,
  maxIntegerBits: 128,
};
test('core admits terminal Shor recovery only with exact channel and internal fault evidence', () => {
  const p = compileShorTerminalRecoveryPlanningArtifact(r);
  assert.equal(p.status, 'compiled-verified-Shor-terminal-recovery-planning-artifact');
  assert.equal(p.certificate?.resources.recoveryCcX, 4);
  assert.equal(p.certificate?.internalSingleFaultSensitivityDetected, true);
  assert.equal(p.certificate?.encodedProtectionAfterRecovery, false);
  assert.equal(
    compileShorTerminalRecoveryPlanningArtifact({ ...r, requireInternalSingleFaultTolerance: true })
      .status,
    'Shor-terminal-recovery-scope-incompatible',
  );
  assert.equal(
    compileShorTerminalRecoveryPlanningArtifact({
      ...r,
      executionIntent: 'continued-encoded-computation',
    }).status,
    'Shor-terminal-recovery-scope-incompatible',
  );
  assert.equal(
    compileShorTerminalRecoveryPlanningArtifact({ ...r, maxRecoveryCcX: 3 }).status,
    'Shor-terminal-recovery-resource-cap-withheld',
  );
});
