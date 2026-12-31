import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
for (const [mode, seed, expected] of [
  ['legacy-binary64', 2, 'a2'],
  ['exact-centered', 7, 'a1'],
] as const) {
  test(`Born-selected nonmodal state is never its own alternative: ${mode}`, () => {
    const s = new QuantumScheduler({
      scheduling: {
        autoSchedule: false,
        quantumAlgorithm: 'quantum-qaoa',
        quantum: { subspaceObjectivePrecision: mode, select: 'born', layers: 1, seed },
      },
    });
    try {
      for (let i = 0; i < 4; i++)
        s.registerAgent({
          id: `a${i}`,
          name: `a${i}`,
          type: 'developer',
          capabilities: ['js'],
          state: 'idle',
          load: i / 10,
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
      const d = s.scheduleTask(s.getTasks()[0]!.id);
      assert.ok(d);
      assert.equal(d.agentId, expected);
      assert.equal(d.alternatives.length, 2);
      assert.ok(d.alternatives.every((a) => a.agentId !== d.agentId));
      assert.equal(new Set(d.alternatives.map((a) => a.agentId)).size, 2);
      assert.ok(d.alternatives[0]!.probability >= d.alternatives[1]!.probability);
      if (mode === 'legacy-binary64')
        assert.deepEqual(
          d.alternatives.map((a) => a.agentId),
          ['a0', 'a1'],
        );
    } finally {
      s.shutdown();
    }
  });
}
