import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCircuitBatchCheckpoint } from '../src/research/circuit-batch-checkpoint-ledger.js';
import { planCircuitBatchRecovery } from '../src/research/circuit-batch-checkpoint-replay.js';
import { verifyCircuitBatchRecovery } from '../src/research/circuit-batch-recovery-replay.js';
const d = (x: string) => x.repeat(64);
test('independent checkpoint recovery replay rejects forged skipped-prefix count', () => {
  const manifest = [
      { circuitId: 'a', definitionDigest: d('a') },
      { circuitId: 'b', definitionDigest: d('b') },
    ],
    first = {
      index: 0,
      circuitId: 'a',
      definitionDigest: d('a'),
      resultDigest: d('c'),
      outputPersisted: true,
      registerDestroyed: true,
    },
    checkpoint = certifyCircuitBatchCheckpoint({
      manifest,
      completedPrefix: [],
      allocationNodes: 8,
    }),
    r = { manifest, checkpoint, persistedRecords: [first], recoveryAllocationNodes: 4 },
    p = planCircuitBatchRecovery(r);
  assert.equal(verifyCircuitBatchRecovery(r, p).status, 'verified-circuit-batch-recovery-plan');
  const bad = structuredClone(p);
  if (!bad.certificate) throw new Error('missing recovery');
  bad.certificate.skipCompletedCircuits = 2;
  assert.equal(verifyCircuitBatchRecovery(r, bad).status, 'recovery-proof-mismatch');
});
