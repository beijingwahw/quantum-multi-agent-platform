import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileElasticStateVectorBatchPlan } from '../src/core/qpu/elastic-state-vector-batch-plan.js';
import { verifyElasticStateVectorBatchPlan } from '../src/core/qpu/elastic-state-vector-batch-plan-replay.js';
const b = { stateDestroyed: true, resultsPersisted: true };
test('independent core elastic artifact replay rejects reintroduced memory-invalid runtime option', () => {
  const r = {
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
          runtimeOptions: [
            { nodes: 2, durationTicks: 1 },
            { nodes: 4, durationTicks: 5 },
          ],
          completedBoundary: b,
        },
        {
          id: 'small',
          qubits: 25,
          runtimeOptions: [
            { nodes: 1, durationTicks: 10 },
            { nodes: 4, durationTicks: 10 },
          ],
          completedBoundary: b,
        },
      ],
    },
    p = compileElasticStateVectorBatchPlan(r),
    a = verifyElasticStateVectorBatchPlan(r, p);
  assert.equal(a.status, 'verified-elastic-state-vector-batch-plan-artifact');
  const bad = structuredClone(p);
  if (!bad.certificate) throw new Error('missing plan');
  bad.certificate.planRequest.circuits[0]!.runtimeOptions.push({ nodes: 2, durationTicks: 1 });
  assert.equal(verifyElasticStateVectorBatchPlan(r, bad).status, 'proof-mismatch');
});
