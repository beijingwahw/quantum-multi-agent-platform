import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeFixedIntervalCapacity,
  type FixedIntervalCapacityRequest,
} from '../src/research/fixed-interval-capacity-flow.js';
const r: FixedIntervalCapacityRequest = {
  resources: 2,
  maxWork: 100000,
  tasks: [
    { id: 'A', start: 0, end: 4, value: 9 },
    { id: 'B', start: 0, end: 2, value: 6 },
    { id: 'C', start: 2, end: 4, value: 6 },
    { id: 'D', start: 1, end: 3, value: 11 },
    { id: 'E', start: 4, end: 5, value: -9 },
  ],
};
test('exact interval timeline min-cost flow admits weighted overlapping tasks on two resources and excludes negative value', () => {
  const e = optimizeFixedIntervalCapacity(r);
  assert.equal(e.status, 'certified-optimal');
  assert.ok(e.certificate);
  assert.equal(e.certificate.objectiveValue, '23');
  assert.deepEqual(e.certificate.assignments.map((a) => a.taskId).sort(), ['B', 'C', 'D']);
  assert.equal(optimizeFixedIntervalCapacity({ ...r, maxWork: 1 }).status, 'work-budget-exhausted');
});
test('independent subset overlap census matches exact fixed-interval flow over small deterministic cases', () => {
  let seed = 19;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let trial = 0; trial < 32; trial++) {
    const tasks = Array.from({ length: 7 }, (_, i) => {
      const start = draw(5);
      return { id: String(i), start, end: start + 1 + draw(3), value: draw(11) - 3 };
    });
    const resources = 1 + draw(3);
    let best = 0;
    for (let mask = 0; mask < 1 << tasks.length; mask++) {
      const rows = tasks.filter((_, i) => (mask & (1 << i)) !== 0);
      if (
        rows.some(
          (x) => rows.filter((y) => y.start <= x.start && x.start < y.end).length > resources,
        )
      )
        continue;
      best = Math.max(
        best,
        rows.reduce((s, x) => s + x.value, 0),
      );
    }
    const e = optimizeFixedIntervalCapacity({ tasks, resources, maxWork: 100000 });
    assert.equal(e.status, 'certified-optimal');
    assert.equal(e.certificate?.objectiveValue, String(best));
  }
});
