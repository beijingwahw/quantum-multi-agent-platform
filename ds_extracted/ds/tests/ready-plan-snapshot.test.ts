import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  captureHighestReadyTaskPlanIdentity,
  captureCompleteHighestReadyMenu,
  sameReadyTaskPlanIdentity,
} from '../src/core/qpu/ready-plan-snapshot.js';
test('pure ready plan snapshot retains actual order, exact complete tier and spare cap without input mutation', () => {
  const ready = [
    { id: 'a', priority: 'critical' },
    { id: 'b', priority: 'critical' },
    { id: 'c', priority: 'low' },
  ] as const;
  const single = captureHighestReadyTaskPlanIdentity(ready, 'b', 1, 'Spin');
  assert.deepEqual(single.readyTaskIds, ['a', 'b', 'c']);
  assert.equal(single.priority, 'critical');
  assert.equal(single.spareConcurrency, 1);
  assert.throws(
    () => captureHighestReadyTaskPlanIdentity(ready, 'c', 1, 'Spin'),
    /below the current highest/,
  );
  assert.throws(
    () => captureHighestReadyTaskPlanIdentity(ready, 'a', 0, 'Spin'),
    /No current spare/,
  );
  assert.throws(
    () => captureHighestReadyTaskPlanIdentity([ready[0], ready[0]], 'a', 1, 'Spin'),
    /Invalid current ready/,
  );
  assert.throws(
    () => captureHighestReadyTaskPlanIdentity(ready, 'a', -1, 'Spin'),
    /spare concurrency/,
  );
  const input = {
      tasks: [
        { id: 'b', value: 2 },
        { id: 'a', value: 1 },
      ],
      maximumConcurrentJobs: 2,
    },
    q = captureCompleteHighestReadyMenu(ready, 1, input);
  assert.deepEqual(q.model.tasks, [
    { id: 'a', value: 1 },
    { id: 'b', value: 2 },
  ]);
  assert.equal(q.model.maximumConcurrentJobs, 1);
  assert.equal(input.tasks[0]!.id, 'b');
  assert.throws(
    () =>
      captureCompleteHighestReadyMenu(ready, 1, {
        ...input,
        tasks: [input.tasks[0]!],
      }),
    /complete actual highest/,
  );
  const a = { ...single, model: { a: 1 }, scope: 'read-only' },
    b = structuredClone(a);
  assert.equal(sameReadyTaskPlanIdentity(a, b, [true], [true]), true);
  assert.equal(sameReadyTaskPlanIdentity(a, b, [true], [false]), false);
  assert.equal(sameReadyTaskPlanIdentity(a, { ...b, readyTaskIds: ['b', 'a', 'c'] }), false);
});
