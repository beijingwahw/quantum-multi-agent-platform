import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeTask } from './helpers/fixtures.js';
test('deep real dependency chain can be cancelled and cascade without overflowing the JS stack', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false, pendingTimeoutMs: 0 } });
  try {
    const first = s.submitTask(makeTask('root', 'js'));
    let previous = first;
    for (let i = 1; i < 5000; i++)
      previous = s.submitTask({ ...makeTask('chain' + i, 'js'), dependencies: [previous.id] });
    assert.equal(s.completeTask(first.id, false), true);
    assert.equal(previous.status, 'failed');
    assert.equal(s.getSystemMetrics().failedTasks, 5000);
    assert.deepEqual(s.checkInvariants(), []);
  } finally {
    s.shutdown();
  }
});
test('large live dependency closure does not recurse on the JS call stack', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false, pendingTimeoutMs: 0 } });
  try {
    const tasks = Array.from({ length: 12000 }, (_, i) => s.submitTask(makeTask('t' + i, 'js')));
    for (let i = 1; i < tasks.length; i++) tasks[i]!.dependencies.push(tasks[i - 1]!.id);
    assert.doesNotThrow(() =>
      s.submitTask({ ...makeTask('end', 'js'), dependencies: [tasks.at(-1)!.id] }),
    );
    tasks[0]!.dependencies.push(tasks.at(-1)!.id);
    assert.throws(
      () => s.submitTask({ ...makeTask('cycle', 'js'), dependencies: [tasks.at(-1)!.id] }),
      /dependency cycle/,
    );
  } finally {
    s.shutdown();
  }
});

test('throwing failure listener does not strand downstream state and original error still propagates', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  try {
    const root = s.submitTask(makeTask('root', 'js')),
      child = s.submitTask({ ...makeTask('child', 'js'), dependencies: [root.id] }),
      grand = s.submitTask({ ...makeTask('grand', 'js'), dependencies: [child.id] });
    const error = new Error('listener exploded');
    s.on('task_failed', ({ taskId }: { taskId: string }) => {
      if (taskId === root.id) throw error;
    });
    assert.throws(
      () => s.completeTask(root.id, false),
      (e) => e === error,
    );
    assert.equal(root.status, 'failed');
    assert.equal(child.status, 'failed');
    assert.equal(grand.status, 'failed');
    assert.deepEqual(s.checkInvariants(), []);
  } finally {
    s.shutdown();
  }
});
import { EventEmitter } from 'node:events';
import { TaskLifecycleManager } from '../src/core/task-lifecycle-manager.js';
test('a sweep is finite even if failure listeners submit new unsatisfiable tasks', () => {
  const events = new EventEmitter();
  const manager = new TaskLifecycleManager({
    config: {
      scheduling: { autoSchedule: false, failFastUnsatisfiable: true, pendingTimeoutMs: 0 },
    },
    agents: new Map(),
    agentStats: new Map(),
    events,
    generateQuantumState: () => ({
      id: 'q',
      amplitude: 1,
      phase: 0,
      collapsed: false,
      position: { x: 0, y: 0, z: 0 },
    }),
    scheduleTask: () => null,
    reschedulePendingTasks: () => {},
  });
  let failed = 0;
  events.on('task_failed', () => {
    failed++;
    if (failed < 4) manager.submitTask(makeTask('spawn-' + failed, 'absent'));
  });
  manager.submitTask(makeTask('root', 'absent'));
  manager.sweep();
  assert.equal(failed, 1);
  assert.equal(manager.pendingTaskCount, 1);
  manager.sweep();
  assert.equal(failed, 2);
  assert.equal(manager.pendingTaskCount, 1);
});

test('timer sweep reports listener failures but processes the rest of its original snapshot', () => {
  const events = new EventEmitter();
  const manager = new TaskLifecycleManager({
    config: {
      scheduling: { autoSchedule: false, failFastUnsatisfiable: true, pendingTimeoutMs: 0 },
    },
    agents: new Map(),
    agentStats: new Map(),
    events,
    generateQuantumState: () => ({
      id: 'q',
      amplitude: 1,
      phase: 0,
      collapsed: false,
      position: { x: 0, y: 0, z: 0 },
    }),
    scheduleTask: () => null,
    reschedulePendingTasks: () => {},
  });
  const first = manager.submitTask(makeTask('one', 'absent')),
    second = manager.submitTask(makeTask('two', 'absent'));
  events.on('task_failed', ({ taskId }: { taskId: string }) => {
    if (taskId === first.id) throw new Error('listener error');
  });
  assert.doesNotThrow(() => manager.sweep());
  assert.equal(first.status, 'failed');
  assert.equal(second.status, 'failed');
  assert.equal(manager.failedTaskCount, 2);
});

test('pending candidate snapshot never presents a duplicated task identity to matching', () => {
  const manager = new TaskLifecycleManager({
    config: { scheduling: { autoSchedule: false } },
    agents: new Map(),
    agentStats: new Map(),
    events: new EventEmitter(),
    generateQuantumState: () => ({
      id: 'q',
      amplitude: 1,
      phase: 0,
      collapsed: false,
      position: { x: 0, y: 0, z: 0 },
    }),
    scheduleTask: () => null,
    reschedulePendingTasks: () => {},
  });
  const first = manager.submitTask(makeTask('first', 'absent', 'high'));
  const second = manager.submitTask(makeTask('second', 'absent', 'medium'));
  // A stale duplicated bucket reference must not lift matching cardinality.
  manager.setPendingBucket('high', [first.id, first.id]);
  manager.setPendingBucket('medium', [second.id, first.id]);
  assert.deepEqual(
    manager.collectPendingCandidates().map((x) => x.id),
    [first.id, second.id],
  );
});
