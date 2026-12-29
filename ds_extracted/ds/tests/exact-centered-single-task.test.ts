import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import type { QuantumAlgorithm } from '../src/core/quantum-scheduler.js';
import { FULLSPACE_QUBIT_LIMIT } from '../src/core/constants.js';
function fixture(algorithm: QuantumAlgorithm, cap = 100, work = 100000) {
  const s = new QuantumScheduler({
    scheduling: {
      quantumAlgorithm: algorithm,
      autoSchedule: false,
      quantum: {
        subspaceObjectivePrecision: 'exact-centered',
        subspaceCap: cap,
        maxExactSubspaceCostWork: work,
        layers: 1,
        anneal: { tau: 1, steps: 2 },
        seed: 9,
        shots: 16,
      },
    },
  });
  for (let i = 0; i <= FULLSPACE_QUBIT_LIMIT; i++)
    s.registerAgent({
      id: `a${i}`,
      name: `a${i}`,
      type: 'developer',
      capabilities: ['js'],
      state: 'idle',
      load: 0,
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
for (const algorithm of ['quantum-qaoa', 'quantum-annealing'] as const)
  test(`direct ${algorithm} honors exact-centered beyond fullspace limit`, () => {
    const s = fixture(algorithm);
    try {
      const d = s.scheduleTask(s.getTasks()[0]!.id);
      assert.ok(d);
      assert.match(d.reasoning, /exact-centered subspace/);
      assert.ok(d.confidence > 0.9999999);
      assert.equal(s.getTasks()[0]!.status, 'assigned');
    } finally {
      s.shutdown();
    }
  });
test('single task exact-centered admission failure cannot silently run legacy fullspace', () => {
  for (const [cap, work] of [
    [1, 100000],
    [100, 1],
  ] as const) {
    const s = fixture('quantum-qaoa', cap, work);
    try {
      assert.throws(
        () => s.scheduleTask(s.getTasks()[0]!.id),
        /exact-centered single-task subspace unavailable|work bound/,
      );
      assert.equal(s.getTasks()[0]!.status, 'pending');
    } finally {
      s.shutdown();
    }
  }
});
