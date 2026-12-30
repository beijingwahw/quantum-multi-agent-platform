import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileElasticStateVectorBatchPlan } from '../src/core/qpu/elastic-state-vector-batch-plan.js';
const b = { stateDestroyed: true, resultsPersisted: true };
test('core elastic simulation planner removes memory-invalid runtime options before exact route selection', () => {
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
    p = compileElasticStateVectorBatchPlan(r);
  assert.equal(p.status, 'compiled-verified-elastic-state-vector-batch-plan');
  assert.deepEqual(p.certificate?.planRequest.circuits[0]?.runtimeOptions, [
    { nodes: 4, durationTicks: 5 },
  ]);
  assert.deepEqual(
    p.certificate?.selected.steps.map((x) => x.nodes),
    [4, 1],
  );
  assert.equal(p.certificate?.simulationExecuted, false);
});
