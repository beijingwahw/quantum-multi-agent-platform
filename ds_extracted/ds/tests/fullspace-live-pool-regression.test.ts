import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import type { Agent, Task } from '../src/types/quantum-types.js';

function fixture(): QuantumScheduler {
  const scheduler = new QuantumScheduler({
    scheduling: {
      quantumAlgorithm: 'quantum-qaoa',
      autoSchedule: false,
      quantum: {
        subspaceCap: 1,
        qubitCap: 2,
        layers: 3,
        select: 'shots-best',
        shots: 256,
        seed: 12,
      },
    },
  });
  const agent = (id: string, load: number): Agent => ({
    id,
    name: id,
    type: 'developer',
    capabilities: ['js'],
    state: 'idle',
    load,
    position: { x: 0, y: 0, z: 0 },
    quantumEntanglement: [],
    lastHeartbeat: new Date(),
  });
  const task = (name: string): Omit<Task, 'id' | 'createdAt' | 'updatedAt' | 'quantumState'> => ({
    name,
    type: 'batch',
    priority: 'high',
    requirements: [{ type: 'capability', name: 'js', value: null, weight: 1 }],
    dependencies: [],
    estimatedDuration: 100,
    actualDuration: 0,
    status: 'pending',
  });
  scheduler.registerAgent(agent('a', 0));
  scheduler.registerAgent(agent('b', 50));
  scheduler.submitTask(task('T1'));
  scheduler.submitTask(task('T2'));
  return scheduler;
}

for (const asyncMode of [false, true]) {
  test(`fullspace chunks exclude earlier occupied agents (${asyncMode ? 'async' : 'sync'})`, async () => {
    const scheduler = fixture();
    try {
      const report = asyncMode
        ? await scheduler.scheduleBatchQuantumAsync()
        : scheduler.scheduleBatchQuantum();
      assert.equal(report.representation, 'fullspace');
      assert.equal(report.solutions.length, 2);
      assert.equal(report.assigned, 2);
      assert.deepEqual(
        report.assignments.map((a) => [a.taskName, a.agentId]),
        [
          ['T1', 'a'],
          ['T2', 'b'],
        ],
      );
      assert.ok(scheduler.getTasks().every((t) => t.status === 'assigned'));
      // Legacy ratio is only a solver-local comparison and never a global proof.
      // New report evidence scope should be asserted once implemented.
    } finally {
      scheduler.shutdown();
    }
  });
}
