import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
function fixture(work = 100000) {
  const s = new QuantumScheduler({
    scheduling: {
      quantumAlgorithm: 'quantum-qaoa',
      autoSchedule: false,
      quantum: {
        subspaceObjectivePrecision: 'exact-centered',
        maxExactSubspaceCostWork: work,
        subspaceCap: 100,
        layers: 1,
        seed: 4,
        shots: 128,
      },
    },
  });
  for (const id of ['a', 'b'])
    s.registerAgent({
      id,
      name: id,
      type: 'developer',
      capabilities: ['js'],
      state: 'idle',
      load: 0,
      position: { x: 0, y: 0, z: 0 },
      quantumEntanglement: [],
      lastHeartbeat: new Date(),
    });
  for (const name of ['t1', 't2'])
    s.submitTask({
      name,
      type: 'batch',
      priority: 'high',
      requirements: [{ type: 'capability', name: 'js', value: null, weight: 1 }],
      dependencies: [],
      estimatedDuration: 100,
      actualDuration: 0,
      status: 'pending',
    });
  return s;
}
for (const asyncMode of [false, true])
  test('scheduler exact-centered mode returns distinct exact evidence ' + asyncMode, async () => {
    const s = fixture();
    try {
      const r = asyncMode ? await s.scheduleBatchQuantumAsync() : s.scheduleBatchQuantum();
      assert.equal(r.assigned, 2);
      assert.equal(r.representation, 'subspace');
      assert.equal(r.solutions[0]?.solverObjectiveEvidence?.referenceStatus, 'exact-centered');
      assert.equal(r.optimalityEvidence?.exactLocalSolverReferenceComplete, true);
      assert.equal(r.solutions[0]?.exactCenteredPhaseResolutionCollisions, 0);
    } finally {
      s.shutdown();
    }
  });
test('requested exact-centered cost work exhaustion never silently falls back or applies assignments', () => {
  const s = fixture(1);
  try {
    assert.throws(() => s.scheduleBatchQuantum(), /work bound/);
    assert.ok(s.getTasks().every((t) => t.status === 'pending'));
  } finally {
    s.shutdown();
  }
});

test('malformed scheduler dimension and exact objective work caps reject before any scheduling', () => {
  for (const quantum of [
    { subspaceCap: NaN },
    { subspaceCap: 1.5 },
    { qubitCap: Infinity },
    { maxExactSubspaceCostWork: 0 },
  ])
    assert.throws(() => new QuantumScheduler({ scheduling: { quantum } }), /Invalid scheduler/);
});
