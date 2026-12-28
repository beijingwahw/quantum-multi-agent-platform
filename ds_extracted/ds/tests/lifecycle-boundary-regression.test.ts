import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeTask, makeAgent, sleep } from './helpers/fixtures.js';
test('late completion after cancellation never releases a second occupied assignment', () => {
  const s = new QuantumScheduler({ scheduling: { maxConcurrentTasks: 1 } });
  try {
    s.registerAgent(makeAgent('a', ['js']));
    s.registerAgent(makeAgent('b', ['js']));
    const first = s.submitTask(makeTask('first', 'js')),
      second = s.submitTask(makeTask('second', 'js')),
      third = s.submitTask(makeTask('third', 'js'));
    s.updateTaskStatus(first.id, 'cancelled');
    assert.equal(second.status, 'assigned');
    assert.equal(third.status, 'pending');
    assert.equal(s.completeTask(first.id, true), false);
    assert.equal(first.status, 'cancelled');
    assert.equal(third.status, 'pending');
    assert.deepEqual(s.checkInvariants(), []);
  } finally {
    s.shutdown();
  }
});
test('public status setter cannot manufacture an in-flight task without an agent', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  try {
    const t = s.submitTask(makeTask('pending', 'js'));
    assert.throws(() => s.updateTaskStatus(t.id, 'assigned'), /assign.*agent/i);
    assert.equal(t.status, 'pending');
    assert.deepEqual(s.checkInvariants(), []);
  } finally {
    s.shutdown();
  }
});
test('submission requires a new pending task without prior assignment metadata', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  try {
    assert.throws(() => s.submitTask({ ...makeTask('bad', 'js'), status: 'running' }), /pending/);
    assert.throws(
      () => s.submitTask({ ...makeTask('bad', 'js'), assignedAgentId: 'a' }),
      /assignment metadata/,
    );
  } finally {
    s.shutdown();
  }
});
test('retention GC pins a completed dependency until all live dependents resolve', async () => {
  const s = new QuantumScheduler({
    scheduling: { maxConcurrentTasks: 2, sweepInterval: 20 },
    performance: { retentionMs: 30 },
  });
  try {
    s.registerAgent(makeAgent('a', ['js']));
    s.registerAgent(makeAgent('b', ['js']));
    const p = s.submitTask(makeTask('p', 'js')),
      q = s.submitTask(makeTask('q', 'js'));
    const child = s.submitTask({ ...makeTask('child', 'js'), dependencies: [p.id, q.id] });
    s.completeTask(p.id, true);
    p.completedAt = new Date(0);
    await sleep(130);
    assert.ok(s.getTasks().some((t) => t.id === p.id));
    s.completeTask(q.id, true);
    assert.equal(child.status, 'assigned');
    s.completeTask(child.id, true);
    await sleep(100);
    assert.ok(!s.getTasks().some((t) => t.id === p.id));
  } finally {
    s.shutdown();
  }
});
test('new tasks depending on already failed or cancelled parents immediately fail', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  try {
    const p = s.submitTask(makeTask('p', 'js'));
    s.updateTaskStatus(p.id, 'cancelled');
    const child = s.submitTask({ ...makeTask('child', 'js'), dependencies: [p.id] });
    assert.equal(child.status, 'failed');
    assert.equal((child.result as { reason: string }).reason, 'dependency_failed');
    assert.deepEqual(s.checkInvariants(), []);
  } finally {
    s.shutdown();
  }
});
test('submission snapshots caller-owned capability requirement array and objects', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  try {
    const spec = makeTask('req', 'js'),
      task = s.submitTask(spec);
    spec.requirements[0]!.name = 'other';
    spec.requirements.push({ type: 'capability', name: 'extra', weight: 1 });
    assert.deepEqual(
      task.requirements.map((r) => r.name),
      ['js'],
    );
  } finally {
    s.shutdown();
  }
});
test('fail-fast sweep refreshes live capability supply after synchronous failure listeners', async () => {
  const s = new QuantumScheduler({
    scheduling: {
      autoSchedule: false,
      failFastUnsatisfiable: true,
      sweepInterval: 20,
      pendingTimeoutMs: 0,
    },
  });
  try {
    const first = s.submitTask(makeTask('missing-a', 'a')),
      second = s.submitTask(makeTask('missing-b', 'b'));
    s.on('task_failed', ({ taskId }: { taskId: string }) => {
      if (taskId === first.id) s.registerAgent(makeAgent('new', ['b']));
    });
    await sleep(100);
    assert.equal(first.status, 'failed');
    assert.equal(second.status, 'pending');
  } finally {
    s.shutdown();
  }
});

test('terminal cancellation remains idempotent with invariant assertions enabled', () => {
  const before = process.env.QUANTUM_ASSERT_INVARIANTS;
  process.env.QUANTUM_ASSERT_INVARIANTS = '1';
  const s = new QuantumScheduler({});
  try {
    s.registerAgent(makeAgent('a', ['js']));
    const t = s.submitTask(makeTask('one', 'js'));
    s.updateTaskStatus(t.id, 'cancelled');
    assert.equal(s.completeTask(t.id, false, { reason: 'cancelled' }), false);
    assert.equal(s.getSystemMetrics().cancelledTasks, 1);
    assert.deepEqual(s.checkInvariants(), []);
  } finally {
    s.shutdown();
    if (before === undefined) delete process.env.QUANTUM_ASSERT_INVARIANTS;
    else process.env.QUANTUM_ASSERT_INVARIANTS = before;
  }
});
