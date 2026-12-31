import { verifyElasticStateVectorBatchRecovery } from '../src/core/qpu/elastic-state-vector-batch-recovery-replay.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileElasticStateVectorBatchPlan } from '../src/core/qpu/elastic-state-vector-batch-plan.js';
import { compileElasticStateVectorBatchRecovery } from '../src/core/qpu/elastic-state-vector-batch-recovery.js';
import { certifyCircuitBatchCheckpoint } from '../src/research/circuit-batch-checkpoint-ledger.js';
const b = { stateDestroyed: true, resultsPersisted: true },
  d = (x: string) => x.repeat(64);
test('core recovery reoptimizes only the durable uncompleted circuit suffix', () => {
  const original = {
      initialNodes: 4,
      deadlineTicks: 20,
      resizeTicks: 1,
      initialBoundary: b,
      maxDpLabels: 100,
      maxReplayPaths: 10,
      memory: {
        complexAmplitudeBytes: 16,
        nodeMemoryBytes: '17179869184',
        reservedNodeBytes: '1073741824',
        maxNodePower: 4,
        minimumDistributedLocalQubits: 26,
        distributedCommunicationBuffer: true,
      },
      circuits: [
        {
          id: 'large',
          qubits: 30,
          runtimeOptions: [{ nodes: 4, durationTicks: 5 }],
          completedBoundary: b,
        },
        {
          id: 'small',
          qubits: 25,
          runtimeOptions: [{ nodes: 1, durationTicks: 10 }],
          completedBoundary: b,
        },
      ],
    },
    originalPlan = compileElasticStateVectorBatchPlan(original),
    manifest = [
      { circuitId: 'large', definitionDigest: d('a') },
      { circuitId: 'small', definitionDigest: d('b') },
    ],
    completed = {
      index: 0,
      circuitId: 'large',
      definitionDigest: d('a'),
      resultDigest: d('c'),
      outputPersisted: true,
      registerDestroyed: true,
    },
    checkpoint = certifyCircuitBatchCheckpoint({
      manifest,
      completedPrefix: [completed],
      allocationNodes: 4,
    }),
    r = {
      original,
      originalPlan,
      recovery: { manifest, checkpoint, persistedRecords: [completed], recoveryAllocationNodes: 4 },
      elapsedTicks: 5,
    },
    p = compileElasticStateVectorBatchRecovery(r);
  assert.equal(p.status, 'compiled-verified-elastic-batch-recovery-suffix');
  assert.equal(p.certificate?.skipCompletedCircuits, 1);
  assert.deepEqual(
    p.certificate?.suffixPlan?.certificate?.selected.steps.map((x) => x.circuitId),
    ['small'],
  );
  assert.equal(p.certificate?.remainingDeadlineTicks, 15);
  assert.equal(p.certificate?.simulationResumed, false);
  assert.equal(
    verifyElasticStateVectorBatchRecovery(r, p).status,
    'verified-elastic-batch-recovery-suffix-artifact',
  );
  const bad = structuredClone(p);
  if (!bad.certificate) throw new Error('missing artifact');
  bad.certificate.remainingDeadlineTicks = 20;
  assert.equal(verifyElasticStateVectorBatchRecovery(r, bad).status, 'proof-mismatch');
});
