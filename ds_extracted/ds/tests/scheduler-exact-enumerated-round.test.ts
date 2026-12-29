import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
test('a 20-qubit scheduling round with only 120 feasible assignments receives exact enumerated objective evidence', () => {
  const s = new QuantumScheduler({
    scheduling: {
      autoSchedule: false,
      quantumAlgorithm: 'quantum-annealing',
      quantum: { anneal: { tau: 1, steps: 3 } },
    },
  });
  try {
    for (let i = 0; i < 5; i++)
      s.registerAgent({
        id: 'a' + i,
        name: 'a' + i,
        type: 'developer',
        capabilities: ['js'],
        state: 'idle',
        load: i * 3,
        position: { x: 0, y: 0, z: 0 },
        quantumEntanglement: [],
        lastHeartbeat: new Date(),
      });
    for (let i = 0; i < 4; i++)
      s.submitTask({
        name: 't' + i,
        type: 'batch',
        priority: 'high',
        requirements: [{ type: 'capability', name: 'js', value: null, weight: 1 }],
        dependencies: [],
        estimatedDuration: 100,
        actualDuration: 0,
        status: 'pending',
      });
    const x = s.scheduleBatchQuantum();
    assert.equal(x.representation, 'subspace');
    assert.equal(x.subspace?.equivalentQubits, 20);
    assert.equal(x.assigned, 4);
    assert.equal(x.solutions[0]?.solverObjectiveEvidence?.referenceStatus, 'exact-enumerated');
    assert.equal(x.solutions[0]?.solverObjectiveEvidence?.enumeration?.feasibleAssignments, 120);
    assert.equal(x.optimalityEvidence?.exactLocalSolverReferenceComplete, true);
    assert.equal(x.optimalityEvidence?.batchGlobalOptimalityProven, false);
  } finally {
    s.shutdown();
  }
});
