import test from 'node:test';
import assert from 'node:assert/strict';
import { scheduleEventDrivenOperations } from '../src/research/event-driven-scheduling.js';

test('overlaps independent operations while respecting resource contention', () => {
  const result = scheduleEventDrivenOperations([
    { id: 'a', durationCycles: 3, resources: ['q0'] },
    { id: 'b', durationCycles: 2, resources: ['q1'] },
    { id: 'c', durationCycles: 1, resources: ['q0'], dependencies: ['b'] },
  ]);
  assert.deepEqual(result.scheduled, [
    { id: 'a', startCycle: 0, endCycle: 3, resources: ['q0'] },
    { id: 'b', startCycle: 0, endCycle: 2, resources: ['q1'] },
    { id: 'c', startCycle: 3, endCycle: 4, resources: ['q0'] },
  ]);
  assert.equal(result.makespanCycles, 4);
});

test('rejects malformed operations and dependency cycles', () => {
  assert.throws(
    () =>
      scheduleEventDrivenOperations([
        { id: 'a', durationCycles: 1, resources: ['q0'] },
        { id: 'a', durationCycles: 1, resources: ['q1'] },
      ]),
    /unique nonempty ids/,
  );
  assert.throws(
    () =>
      scheduleEventDrivenOperations([
        { id: 'a', durationCycles: 1, resources: ['q0'], dependencies: ['b'] },
      ]),
    /Unknown dependency/,
  );
  assert.throws(
    () =>
      scheduleEventDrivenOperations([
        { id: 'a', durationCycles: 1, resources: ['q0'], dependencies: ['b'] },
        { id: 'b', durationCycles: 1, resources: ['q1'], dependencies: ['a'] },
      ]),
    /contain a cycle/,
  );
});
