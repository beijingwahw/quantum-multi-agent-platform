import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  QuantumScheduler,
  type QuantumEngineConfig,
  type QuantumAlgorithm,
} from '../src/core/quantum-scheduler.js';
import { FULLSPACE_QUBIT_LIMIT } from '../src/core/constants.js';
function fixture(algorithm: QuantumAlgorithm, n: number, quantum: QuantumEngineConfig = {}) {
  const s = new QuantumScheduler({
    scheduling: {
      quantumAlgorithm: algorithm,
      autoSchedule: false,
      quantum: { layers: 1, anneal: { tau: 1, steps: 2 }, seed: 9, shots: 16, ...quantum },
    },
  });
  for (let i = 0; i < n; i++)
    s.registerAgent({
      id: 'a' + i,
      name: 'a' + i,
      type: 'developer',
      capabilities: ['js'],
      state: 'idle',
      load: i,
      position: { x: 0, y: 0, z: 0 },
      quantumEntanglement: [],
      lastHeartbeat: new Date(),
    });
  s.submitTask({
    name: 't',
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
for (const algorithm of ['quantum-qaoa', 'quantum-annealing'] as const) {
  test(`direct ${algorithm} admits all candidates in a feasible subspace beyond fullspace hard limit`, () => {
    const s = fixture(algorithm, FULLSPACE_QUBIT_LIMIT + 1);
    try {
      const d = s.scheduleTask(s.getTasks()[0]!.id);
      assert.ok(d);
      assert.match(d.reasoning, /constraint subspace/);
      assert.ok(d.confidence > 0.9999999);
      assert.equal(s.getTasks()[0]!.status, 'assigned');
      assert.notEqual(d.agentId, d.alternatives[0]?.agentId);
    } finally {
      s.shutdown();
    }
  });
}
test('scheduler qubitCap applies before direct fullspace allocation; the feasible-basis route retains all candidates', () => {
  const s = fixture('quantum-qaoa', 3, { qubitCap: 2, subspaceCap: 3 });
  try {
    const d = s.scheduleTask(s.getTasks()[0]!.id);
    assert.ok(d);
    assert.match(d.reasoning, /constraint subspace/);
    assert.match(d.reasoning, /over 3 agents/);
  } finally {
    s.shutdown();
  }
});
test('over-budget explicit fullspace modes and unavailable subspace do not silently change the requested model', () => {
  for (const quantum of [
    { qubitCap: 2, fullspaceObjectivePrecision: 'exact-primitive-centered' },
    { qubitCap: 2, objectiveModel: 'hardware-qubo' },
    { qubitCap: 2, subspaceCap: 2 },
  ] as const) {
    const s = fixture('quantum-qaoa', 3, quantum);
    try {
      assert.throws(() => s.scheduleTask(s.getTasks()[0]!.id), /single-task.*(?:cap|unavailable)/i);
      assert.equal(s.getTasks()[0]!.status, 'pending');
    } finally {
      s.shutdown();
    }
  }
});
