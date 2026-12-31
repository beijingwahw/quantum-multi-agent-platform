import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyShorDecodeFirstTerminalRecovery } from '../src/research/shor-decode-first-terminal-recovery.js';
import { verifyShorDecodeFirstTerminalRecovery } from '../src/research/shor-decode-first-terminal-recovery-replay.js';
test('independent block equations reproduce complete Shor terminal syndrome and reject forged residual evidence', () => {
  const r = { maxPauliPatterns: 28 },
    p = certifyShorDecodeFirstTerminalRecovery(r),
    v = verifyShorDecodeFirstTerminalRecovery(r, p);
  assert.equal(v.status, 'verified-Shor-decode-first-terminal-recovery');
  assert.deepEqual(v.certificate?.noRecoveryResidualCounts, { I: 16, X: 5, Y: 1, Z: 5 });
  const bad = structuredClone(p);
  bad.certificate!.rows[1]!.syndrome = 0;
  assert.equal(verifyShorDecodeFirstTerminalRecovery(r, bad).status, 'proof-mismatch');
  const bad2 = structuredClone(p);
  bad2.certificate!.noRecoveryResidualCounts.I++;
  assert.equal(verifyShorDecodeFirstTerminalRecovery(r, bad2).status, 'proof-mismatch');
});
