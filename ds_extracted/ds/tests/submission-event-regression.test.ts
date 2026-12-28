import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeTask, makeAgent } from './helpers/fixtures.js';

test('a throwing submission listener leaves a discoverable pending task for retry', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  const error = new Error('submit listener');
  try {
    const fail = () => {
      throw error;
    };
    s.on('task_submitted', fail);
    assert.throws(
      () => s.submitTask(makeTask('retry', 'js')),
      (e) => e === error,
    );
    s.off('task_submitted', fail);
    const task = s.getTasks()[0]!;
    assert.equal(task.status, 'pending');
    assert.equal(s.getSystemMetrics().pendingTasks, 1);
    s.registerAgent(makeAgent('a', ['js']));
    assert.equal(s.reschedulePendingTasks(), 1);
    assert.equal(task.status, 'assigned');
    assert.deepEqual(s.checkInvariants(), []);
  } finally {
    s.shutdown();
  }
});

test('automatic scheduling failure before reservation leaves the admitted task pending', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: true } });
  const error = new Error('solver failed');
  try {
    const original = s.scheduleTask.bind(s);
    s.scheduleTask = () => {
      throw error;
    };
    assert.throws(
      () => s.submitTask(makeTask('solver retry', 'js')),
      (e) => e === error,
    );
    s.scheduleTask = original;
    const task = s.getTasks()[0]!;
    assert.equal(s.getSystemMetrics().pendingTasks, 1);
    s.registerAgent(makeAgent('a', ['js']));
    assert.equal(task.status, 'assigned');
    assert.deepEqual(s.checkInvariants(), []);
  } finally {
    s.shutdown();
  }
});

test('even a throwing submission event honors an already failed dependency', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  const error = new Error('submission failed');
  try {
    const parent = s.submitTask(makeTask('parent', 'js'));
    s.completeTask(parent.id, false);
    s.on('task_submitted', () => {
      throw error;
    });
    assert.throws(
      () => s.submitTask({ ...makeTask('child', 'js'), dependencies: [parent.id] }),
      (e) => e === error,
    );
    const child = s.getTasks().find((t) => t.name === 'child')!;
    assert.equal(child.status, 'failed');
    assert.equal(s.getSystemMetrics().pendingTasks, 0);
    assert.equal(s.getSystemMetrics().failedTasks, 2);
    assert.deepEqual(s.checkInvariants(), []);
  } finally {
    s.shutdown();
  }
});

test('a successful synchronous assignment followed by an event error does not requeue the task', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: true } });
  const error = new Error('assignment event');
  try {
    s.registerAgent(makeAgent('a', ['js']));
    s.on('task_assigned', () => {
      throw error;
    });
    assert.throws(
      () => s.submitTask(makeTask('assigned', 'js')),
      (e) => e === error,
    );
    const task = s.getTasks()[0]!;
    assert.equal(task.status, 'assigned');
    assert.equal(s.getSystemMetrics().pendingTasks, 0);
    assert.deepEqual(s.checkInvariants(), []);
    assert.equal(s.completeTask(task.id, true), true);
    assert.deepEqual(s.checkInvariants(), []);
  } finally {
    s.shutdown();
  }
});
