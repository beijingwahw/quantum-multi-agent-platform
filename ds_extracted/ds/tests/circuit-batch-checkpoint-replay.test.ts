import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCircuitBatchCheckpoint } from '../src/research/circuit-batch-checkpoint-ledger.js';
import {
  verifyCircuitBatchCheckpoint,
  planCircuitBatchRecovery,
} from '../src/research/circuit-batch-checkpoint-replay.js';
const d = (x: string) => x.repeat(64);
test('recovery skips durable suffix after stale checkpoint, but rejects changed committed result or live register', () => {
  const manifest = [
      { circuitId: 'a', definitionDigest: d('a') },
      { circuitId: 'b', definitionDigest: d('b') },
      { circuitId: 'c', definitionDigest: d('c') },
    ],
    first = {
      index: 0,
      circuitId: 'a',
      definitionDigest: d('a'),
      resultDigest: d('d'),
      outputPersisted: true,
      registerDestroyed: true,
    },
    second = {
      index: 1,
      circuitId: 'b',
      definitionDigest: d('b'),
      resultDigest: d('e'),
      outputPersisted: true,
      registerDestroyed: true,
    },
    req = { manifest, completedPrefix: [first], allocationNodes: 8 },
    checkpoint = certifyCircuitBatchCheckpoint(req);
  assert.equal(
    verifyCircuitBatchCheckpoint(req, checkpoint).status,
    'verified-circuit-batch-checkpoint',
  );
  const r = { manifest, checkpoint, persistedRecords: [first, second], recoveryAllocationNodes: 4 },
    p = planCircuitBatchRecovery(r);
  assert.equal(p.status, 'certified-circuit-batch-recovery-plan');
  assert.equal(p.certificate?.skipCompletedCircuits, 2);
  assert.equal(p.certificate?.advancedBeyondPreviousCheckpoint, 1);
  assert.equal(p.certificate?.nextCircuitId, 'c');
  assert.equal(
    planCircuitBatchRecovery({
      ...r,
      persistedRecords: [{ ...first, resultDigest: d('f') }, second],
    }).status,
    'recovery-committed-prefix-mismatch',
  );
  assert.equal(
    planCircuitBatchRecovery({
      ...r,
      persistedRecords: [first, { ...second, registerDestroyed: false }],
    }).status,
    'recovery-suffix-not-safe-to-advance',
  );
});
