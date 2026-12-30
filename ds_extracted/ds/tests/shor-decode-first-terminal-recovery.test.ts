import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyShorDecodeFirstTerminalRecovery } from '../src/research/shor-decode-first-terminal-recovery.js';
test('independently reconstruct published Shor no-recovery Pauli counts and exact terminal correction for all 28 patterns', () => {
  const p = certifyShorDecodeFirstTerminalRecovery({ maxPauliPatterns: 28 });
  assert.equal(p.status, 'certified-Shor-decode-first-terminal-recovery');
  assert.deepEqual(p.certificate?.noRecoveryResidualCounts, { I: 16, X: 5, Y: 1, Z: 5 });
  assert.equal(p.certificate?.rows.length, 28);
  assert.equal(p.certificate?.distinctSyndromes, 22);
  assert.equal(p.certificate?.idealLogicalIdentityOnCorrectableSpan, true);
  assert.equal(p.certificate?.internalFaultToleranceEstablished, false);
  assert.equal(
    certifyShorDecodeFirstTerminalRecovery({ maxPauliPatterns: 27 }).status,
    'shor-terminal-population-budget-withheld',
  );
});
