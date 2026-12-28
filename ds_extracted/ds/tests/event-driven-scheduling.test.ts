import test from 'node:test';
import assert from 'node:assert/strict';
import {
  scheduleEventDrivenOperations,
  verifyEventDrivenSchedule,
} from '../src/research/event-driven-scheduling.js';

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

test('independently verifies a feasible schedule without requiring the scheduler’s chosen order', () => {
  const ops = [
    { id: 'a', durationCycles: 3, resources: ['q0'] },
    { id: 'b', durationCycles: 2, resources: ['q1'] },
    { id: 'c', durationCycles: 1, resources: ['q0'], dependencies: ['b'] },
  ];
  const schedule = scheduleEventDrivenOperations(ops);
  assert.deepEqual(verifyEventDrivenSchedule(ops, schedule), {
    valid: true,
    reason: 'verified-feasible',
  });
  assert.equal(
    verifyEventDrivenSchedule(ops, { ...schedule, scheduled: [...schedule.scheduled].reverse() })
      .valid,
    true,
  );
  const delayed = {
    makespanCycles: 8,
    scheduled: schedule.scheduled.map((op) => ({
      ...op,
      startCycle: op.startCycle + 4,
      endCycle: op.endCycle + 4,
    })),
  };
  assert.equal(verifyEventDrivenSchedule(ops, delayed).valid, true);
});

test('rejects resource clashes, dependency violations, mismatched durations and forged coverage', () => {
  const ops = [
    { id: 'a', durationCycles: 3, resources: ['q0'] },
    { id: 'b', durationCycles: 2, resources: ['q1'] },
    { id: 'c', durationCycles: 1, resources: ['q0'], dependencies: ['b'] },
  ];
  const schedule = scheduleEventDrivenOperations(ops);
  const [a, b, c] = schedule.scheduled;
  const change = (entry: typeof c) => ({ ...schedule, scheduled: [a!, b!, entry!] });
  assert.deepEqual(verifyEventDrivenSchedule(ops, change({ ...c!, startCycle: 2, endCycle: 3 })), {
    valid: false,
    reason: 'resource-overlap',
    operationId: 'c',
    otherOperationId: 'a',
    resource: 'q0',
  });
  assert.equal(
    verifyEventDrivenSchedule(ops, change({ ...c!, startCycle: 1, endCycle: 2 })).reason,
    'dependency-violation',
  );
  assert.equal(
    verifyEventDrivenSchedule(ops, change({ ...c!, endCycle: 5 })).reason,
    'duration-mismatch',
  );
  assert.equal(
    verifyEventDrivenSchedule(ops, change({ ...c!, startCycle: -1 })).reason,
    'invalid-cycle',
  );
  assert.equal(
    verifyEventDrivenSchedule(ops, change({ ...c!, resources: ['q1'] })).reason,
    'resource-mismatch',
  );
  assert.equal(
    verifyEventDrivenSchedule(ops, change({ ...c!, id: 'fake' })).reason,
    'unknown-operation',
  );
  assert.equal(verifyEventDrivenSchedule(ops, change(a)).reason, 'duplicate-operation');
  assert.equal(
    verifyEventDrivenSchedule(ops, { ...schedule, scheduled: [a!, b!] }).reason,
    'missing-operation',
  );
  assert.equal(
    verifyEventDrivenSchedule(ops, { ...schedule, makespanCycles: 10 }).reason,
    'makespan-mismatch',
  );
});

test('rejects malformed dependency and resource identities consistently in producer and verifier', () => {
  const bad = [
    { id: 'a', durationCycles: 1, resources: ['q0'], dependencies: ['b', 'b'] },
    { id: 'b', durationCycles: 1, resources: ['q1'] },
  ];
  assert.throws(() => scheduleEventDrivenOperations(bad), /unique nonempty dependencies/);
  assert.throws(
    () => verifyEventDrivenSchedule(bad, { makespanCycles: 0, scheduled: [] }),
    /unique nonempty dependencies/,
  );
  assert.throws(
    () => scheduleEventDrivenOperations([{ id: 'a', durationCycles: 1, resources: [' '] }]),
    /resources/,
  );
  assert.throws(
    () => scheduleEventDrivenOperations([{ id: ' ', durationCycles: 1, resources: ['q0'] }]),
    /ids/,
  );
});
