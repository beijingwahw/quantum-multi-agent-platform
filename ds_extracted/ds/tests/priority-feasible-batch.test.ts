import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  selectPriorityFeasibleBatch as select,
  verifyHallDeficiency,
} from '../src/core/priority-feasible-batch.js';
test('priority-preserving admission rematches the flexible first task instead of stranding a constrained second task', () => {
  const a = select([0, 1, 2], [0, 1], 2, (t, a) => t === 0 || a === 0);
  assert.deepEqual(a.selected, [0, 1]);
  assert.deepEqual(a.assignment, [1, 0]);
});
test('all 4096 eligibility matrices match an independent exhaustive priority-cardinality oracle at every cap', () => {
  const tasks = [0, 1, 2, 3],
    agents = [0, 1, 2];
  for (let mask = 0; mask < 4096; mask++) {
    const eligible = (t: number, a: number) => (mask & (1 << (3 * t + a))) !== 0;
    for (let cap = 0; cap <= 3; cap++) {
      let best: number[] = [];
      function visit(t: number, used: number, picked: number[]) {
        if (t === tasks.length || picked.length === cap) {
          if (
            picked.length > best.length ||
            (picked.length === best.length && picked.join('') < best.join(''))
          )
            best = picked.slice();
          return;
        }
        for (const a of agents)
          if (!(used & (1 << a)) && eligible(t, a)) visit(t + 1, used | (1 << a), [...picked, t]);
        visit(t + 1, used, picked);
      }
      visit(0, 0, []);
      const got = select(tasks, agents, cap, eligible);
      assert.deepEqual(got.selected, best, 'mask ' + mask + ' cap ' + cap);
      assert.equal(new Set(got.assignment).size, got.selected.length);
      assert.ok(got.assignment.every((a, i) => eligible(got.selected[i]!, a)));
      if (got.firstDeficiency !== null)
        assert.equal(
          verifyHallDeficiency(tasks.length, agents.length, eligible, got.firstDeficiency),
          true,
        );
    }
  }
});

test('failed augmentation exposes a replayable Hall witness, not just a cardinality claim', () => {
  const elig = (t: number, a: number) => (t === 0 ? a === 0 : t === 1 ? a === 0 : a === 1);
  const g = select([0, 1, 2], [0, 1], 2, elig);
  assert.deepEqual(g.firstDeficiency, { taskIndices: [0, 1], neighborAgentIndices: [0] });
  assert.equal(verifyHallDeficiency(3, 2, elig, g.firstDeficiency), true);
  assert.equal(
    verifyHallDeficiency(3, 2, elig, { taskIndices: [0, 1], neighborAgentIndices: [] }),
    false,
  );
  assert.equal(
    verifyHallDeficiency(3, 2, elig, { taskIndices: [0, 0], neighborAgentIndices: [0] }),
    false,
  );
});
