import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import type { Agent, Task } from '../src/types/quantum-types.js';
import type { QuantumBackend } from '../src/core/qpu/quantum-backend.js';
function fixture(fullspace = false) {
  const s = new QuantumScheduler({
    scheduling: {
      quantumAlgorithm: 'quantum-qaoa',
      autoSchedule: false,
      quantum: {
        subspaceCap: fullspace ? 1 : 8,
        qubitCap: fullspace ? 9 : 4,
        layers: 2,
        seed: 12,
        select: 'shots-best',
        shots: 256,
      },
    },
  });
  for (const id of fullspace ? ['a', 'b', 'c'] : ['a', 'b']) {
    const agent: Agent = {
      id,
      name: id,
      type: 'developer',
      capabilities: fullspace && id !== 'c' ? ['a'] : [fullspace ? 'b' : id],
      state: 'idle',
      load: 0,
      position: { x: 0, y: 0, z: 0 },
      quantumEntanglement: [],
      lastHeartbeat: new Date(),
    };
    s.registerAgent(agent);
  }
  const submit = (name: string, cap: string, priority: Task['priority']) =>
    s.submitTask({
      name,
      type: 'batch',
      priority,
      requirements: [{ type: 'capability', name: cap, value: null, weight: 1 }],
      dependencies: [],
      estimatedDuration: 100,
      actualDuration: 0,
      status: 'pending',
    });
  submit('first-a', 'a', 'high');
  submit('second-a', 'a', 'high');
  if (fullspace) submit('third-a', 'a', 'high');
  submit('later-b', 'b', 'medium');
  return s;
}
test('QPU scheduling never submits the impossible individually-feasible priority prefix', async () => {
  const s = fixture();
  let calls = 0;
  const backend: QuantumBackend = {
    name: 'fixture',
    realHardware: false,
    isAvailable: () => true,
    solveIsing: async (_h, _j, n) => {
      calls++;
      assert.equal(n, 4);
      // Only feasible witness of the Hall-admitted priority-first subset.
      return {
        spins: [[-1, 1, 1, -1]],
        occurrences: [10],
        energies: [],
        realHardware: false,
        solver: 'fixture',
      };
    },
  };
  try {
    const a = await s.scheduleBatchQuantumQpu(backend);
    assert.equal(calls, 1);
    assert.deepEqual(
      a.assignments.map((x) => x.taskName),
      ['first-a', 'later-b'],
    );
    assert.equal(s.getTasks().find((t) => t.name === 'second-a')?.status, 'pending');
  } finally {
    s.shutdown();
  }
});
for (const asyncMode of [false, true])
  test('subspace scheduling admits a jointly feasible priority subset ' + asyncMode, async () => {
    const s = fixture();
    try {
      const a = asyncMode ? await s.scheduleBatchQuantumAsync() : s.scheduleBatchQuantum();
      assert.equal(a.representation, 'subspace');
      assert.deepEqual(
        a.assignments.map((x) => x.taskName),
        ['first-a', 'later-b'],
      );
    } finally {
      s.shutdown();
    }
  });

for (const asyncMode of [false, true])
  test('fullspace fallback does not encode a Hall-deficient chunk ' + asyncMode, async () => {
    const s = fixture(true);
    try {
      const a = asyncMode ? await s.scheduleBatchQuantumAsync() : s.scheduleBatchQuantum();
      assert.equal(a.representation, 'fullspace');
      assert.deepEqual(
        a.assignments.map((x) => x.taskName),
        ['first-a', 'second-a', 'later-b'],
      );
      assert.equal(a.solutions.length, 1);
      assert.equal(a.chunks, a.solutions.length);
      assert.equal(a.solutions[0]?.application?.solverWitnessValid, true);
    } finally {
      s.shutdown();
    }
  });
