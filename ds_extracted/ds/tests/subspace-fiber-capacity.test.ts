import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSubspaceModel,
  SubspaceState,
  type SubspaceModel,
} from '../src/core/subspace-optimizer.js';
import type { AssignmentProblem } from '../src/core/quantum-optimizer.js';
const p: AssignmentProblem = {
  taskIds: ['x', 'y'],
  agentIds: ['a', 'b', 'c'],
  weights: [
    [0, 0, 0],
    [0, 0, 0],
  ],
  ineligible: [
    [false, false, true],
    [false, true, false],
  ],
  couplings: new Map(),
  penaltyOneHot: 1,
  penaltyCapacity: 1,
};
test('singleton fibres do not consume the bounded interval buffer and erase a later real mixer edge', () => {
  const m = buildSubspaceModel(p)!;
  assert.equal(m.dimension, 3);
  assert.deepEqual([...m.assignmentAt], [0, 2, 1, 0, 1, 2]);
  assert.deepEqual([...m.mixers[0]!.order], [1, 0, 2]);
  assert.deepEqual([...m.mixers[0]!.runs], [1, 3]);
  assert.deepEqual([...m.mixers[1]!.order], [0, 1, 2]);
  assert.deepEqual([...m.mixers[1]!.runs], [1, 3]);
  const state = new SubspaceState(3);
  state.re[0] = 1;
  state.applyFiberMixer(m.mixers[0]!, Math.PI / 2);
  assert.ok(Math.abs(state.im[2]! + 1) < 1e-12);
  assert.ok(Math.abs(state.re[0]!) < 1e-12);
  state.applyFiberMixer(m.mixers[1]!, Math.PI / 2);
  assert.ok(Math.abs(state.re[1]! + 1) < 1e-12);
  assert.ok(Math.abs(state.im[2]!) < 1e-12);
});

test('compact fiber census matches independently enumerated move and swap edges for all small eligibility masks', () => {
  for (const tasks of [2, 3]) {
    const n = 3;
    for (let mask = 0; mask < 2 ** (tasks * n); mask++) {
      const p: AssignmentProblem = {
        taskIds: Array.from({ length: tasks }, (_, i) => `t${i}`),
        agentIds: ['a', 'b', 'c'],
        weights: Array.from({ length: tasks }, () => [0, 0, 0]),
        ineligible: Array.from({ length: tasks }, (_, i) =>
          Array.from({ length: n }, (_, j) => (mask & (1 << (i * n + j))) !== 0),
        ),
        couplings: new Map(),
        penaltyOneHot: 1,
        penaltyCapacity: 1,
      };
      const m = buildSubspaceModel(p);
      if (m === null) continue;
      const pairs: number[][] =
        tasks < n
          ? Array.from({ length: tasks }, (_, i) => [i])
          : [
              [0, 1],
              [0, 2],
              [1, 2],
            ];
      for (let g = 0; g < pairs.length; g++) {
        const group: SubspaceModel['mixers'][number] = m.mixers[g]!,
          vary = pairs[g]!;
        assert.equal(group.order.length, m.dimension);
        assert.equal(new Set(group.order).size, m.dimension);
        assert.ok(group.runs.length <= m.dimension && group.runs.length % 2 === 0);
        const actual: string[] = [],
          expected: string[] = [];
        for (let r = 0; r < group.runs.length; r += 2) {
          const a = group.runs[r]!,
            b = group.runs[r + 1]!;
          assert.ok(b - a >= 2);
          for (let i = a; i < b; i++)
            for (let j = i + 1; j < b; j++) {
              const x = group.order[i]!,
                y = group.order[j]!;
              actual.push(`${Math.min(x, y)}:${Math.max(x, y)}`);
            }
        }
        for (let x = 0; x < m.dimension; x++)
          for (let y = x + 1; y < m.dimension; y++)
            if (
              Array.from({ length: tasks }, (_, i) => i).every(
                (i) =>
                  vary.includes(i) ||
                  m.assignmentAt[x * tasks + i] === m.assignmentAt[y * tasks + i],
              )
            )
              expected.push(`${x}:${y}`);
        assert.deepEqual(actual.sort(), expected.sort(), `tasks=${tasks},mask=${mask},g=${g}`);
      }
    }
  }
});
