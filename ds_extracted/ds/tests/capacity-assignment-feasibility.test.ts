import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  certifyCapacityAssignmentFeasibility as cert,
  type CapacityAssignmentModel,
} from '../src/research/capacity-assignment-dual-proof.js';
const r: CapacityAssignmentModel = {
  agentIds: ['a', 'b'],
  capacities: [2, 2],
  taskIds: ['t0', 't1', 't2', 't3'],
  scores: [
    [0, null],
    [-1, null],
    [2, null],
    [null, 1],
  ],
};
test('individual eligibility and aggregate capacity can both hold while a Hall capacity subset fails', () => {
  const a = cert(r);
  assert.equal(a.status, 'capacity-hall-deficient');
  assert.equal(a.matched, 3);
  assert.deepEqual(a.hallWitness, {
    taskIds: ['t0', 't1', 't2'],
    neighborAgentIds: ['a'],
    neighborCapacity: '2',
    deficiency: '1',
    matchingUpperBound: '3',
  });
  const b = cert({ ...r, capacities: [3, 1] });
  assert.equal(b.status, 'all-tasks-feasible');
  assert.equal(b.hallWitness, null);
});
test('independent exhaustive Hall subset census agrees on 128 bounded capacitated masks', () => {
  for (let i = 0; i < 128; i++) {
    const taskCount = 1 + (i % 6),
      agentCount = 1 + (i % 4),
      capacities = Array.from({ length: agentCount }, (_, a) => (i + a * 3) % 5),
      scores = Array.from({ length: taskCount }, (_, t) =>
        Array.from({ length: agentCount }, (_, a) =>
          (i * 17 + t * 19 + a * 7 + i * t * a) % 5 < 2 ? null : -1,
        ),
      );
    let deficiency = 0;
    for (let mask = 0; mask < 1 << taskCount; mask++) {
      const left = Array.from({ length: taskCount }, (_, t) => t).filter(
        (t) => (mask & (1 << t)) !== 0,
      );
      const right = Array.from({ length: agentCount }, (_, a) => a).filter((a) =>
        left.some((t) => scores[t]![a] !== null),
      );
      deficiency = Math.max(
        deficiency,
        left.length - right.reduce((s, a) => s + capacities[a]!, 0),
      );
    }
    const q = cert({
      agentIds: Array.from({ length: agentCount }, (_, i) => 'a' + i),
      taskIds: Array.from({ length: taskCount }, (_, i) => 't' + i),
      capacities,
      scores,
    });
    assert.equal(q.unassigned, deficiency);
    assert.equal(q.maximumCardinalityProved, true);
  }
});
