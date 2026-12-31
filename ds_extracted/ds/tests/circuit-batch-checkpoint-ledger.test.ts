import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCircuitBatchCheckpoint } from '../src/research/circuit-batch-checkpoint-ledger.js';
const d = (x: string) => x.repeat(64);
test('circuit checkpoint binds exact persisted ordered prefix and safe lifecycle boundary', () => {
  const r = {
      manifest: [
        { circuitId: 'a', definitionDigest: d('a') },
        { circuitId: 'b', definitionDigest: d('b') },
      ],
      completedPrefix: [
        {
          index: 0,
          circuitId: 'a',
          definitionDigest: d('a'),
          resultDigest: d('c'),
          outputPersisted: true,
          registerDestroyed: true,
        },
      ],
      allocationNodes: 8,
    },
    p = certifyCircuitBatchCheckpoint(r);
  assert.equal(p.status, 'certified-circuit-batch-checkpoint');
  assert.equal(p.certificate?.nextIndex, 1);
  assert.equal(p.certificate?.nextCircuitId, 'b');
  const bad = structuredClone(r);
  bad.completedPrefix[0]!.registerDestroyed = false;
  assert.equal(
    certifyCircuitBatchCheckpoint(bad).status,
    'checkpoint-boundary-not-durable-or-state-live',
  );
  bad.completedPrefix[0]!.registerDestroyed = true;
  bad.completedPrefix[0]!.index = 1;
  assert.equal(certifyCircuitBatchCheckpoint(bad).status, 'checkpoint-prefix-identity-mismatch');
});
