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

test('uses explicit priority before stable input order at equal event times', () => {
  const result = scheduleEventDrivenOperations([
    { id: 'low', durationCycles: 2, resources: ['q0'], priority: 1 },
    { id: 'high', durationCycles: 1, resources: ['q0'], priority: 4 },
  ]);
  assert.deepEqual(
    result.scheduled.map(({ id, startCycle, endCycle }) => ({ id, startCycle, endCycle })),
    [
      { id: 'high', startCycle: 0, endCycle: 1 },
      { id: 'low', startCycle: 1, endCycle: 3 },
    ],
  );
  assert.throws(
    () =>
      scheduleEventDrivenOperations([
        { id: 'bad', durationCycles: 1, resources: ['q0'], priority: 0.5 },
      ]),
    /priority.*safe integer/,
  );
});

test('rejects cumulative cycle overflow without forbidding safe parallel schedules', () => {
  const max = Number.MAX_SAFE_INTEGER;
  assert.equal(
    scheduleEventDrivenOperations([
      { id: 'a', resources: ['q0'], durationCycles: max - 1 },
      { id: 'b', resources: ['q0'], durationCycles: 1 },
    ]).makespanCycles,
    max,
  );
  assert.throws(
    () =>
      scheduleEventDrivenOperations([
        { id: 'a', resources: ['q0'], durationCycles: max },
        { id: 'b', resources: ['q0'], durationCycles: 1 },
      ]),
    /cycle exceeds safe integer range/,
  );
  assert.equal(
    scheduleEventDrivenOperations([
      { id: 'a', resources: ['q0'], durationCycles: max },
      { id: 'b', resources: ['q1'], durationCycles: max },
    ]).makespanCycles,
    max,
  );
});
