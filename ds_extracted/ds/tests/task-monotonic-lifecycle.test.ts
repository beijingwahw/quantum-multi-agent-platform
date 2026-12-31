import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeAgent, sleep } from './helpers/fixtures.js';
function task(name: string, cap: string) {
  return {
    name,
    type: 'test',
    priority: 'medium' as const,
    requirements: [{ name: cap, type: 'capability' as const, value: null, weight: 1 }],
    dependencies: [],
    estimatedDuration: 1000,
    actualDuration: 0,
    status: 'pending' as const,
  };
}
test('wall jumps and mutable public timestamps cannot accelerate or postpone pending or assigned timeout', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 10000 });
  let elapsed = 0;
  const s = new QuantumScheduler(
    { scheduling: { taskTimeout: 100, pendingTimeoutMs: 100, sweepInterval: 5 } },
    () => elapsed,
  );
  try {
    s.registerAgent(makeAgent('a', ['js']));
    const a = s.submitTask(task('active', 'js')),
      p = s.submitTask(task('pending', 'unknown'));
    assert.equal(a.status, 'assigned');
    assert.equal(p.status, 'pending');
    t.mock.timers.setTime(1_000_000);
    a.assignedAt = new Date(0);
    p.createdAt = new Date(0);
    await sleep(35);
    assert.equal(a.status, 'assigned');
    assert.equal(p.status, 'pending');
    elapsed = 101;
    t.mock.timers.setTime(0);
    a.assignedAt = new Date(1_000_000);
    p.createdAt = new Date(1_000_000);
    await sleep(35);
    assert.equal(a.status, 'failed');
    assert.equal(p.status, 'failed');
    assert.deepEqual(a.result, { reason: 'timeout', elapsedMs: 101 });
    assert.deepEqual(p.result, { reason: 'pending_timeout', elapsedMs: 101 });
    assert.equal(a.actualDuration, 101);
    assert.equal(p.actualDuration, 101);
    assert.deepEqual(s.checkInvariants(), []);
  } finally {
    s.shutdown();
  }
});
test('terminal retention uses actual monotonic completion and ignores forged wall timestamps', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 10000 });
  let elapsed = 0;
  const s = new QuantumScheduler(
    { scheduling: { autoSchedule: false, sweepInterval: 5 }, performance: { retentionMs: 50 } },
    () => elapsed,
  );
  try {
    const a = s.submitTask(task('pending', 'unknown'));
    s.completeTask(a.id, true);
    a.completedAt = new Date(0);
    a.updatedAt = new Date(0);
    t.mock.timers.setTime(1_000_000);
    await sleep(30);
    assert.ok(s.getTasks().some((v) => v.id === a.id));
    elapsed = 51;
    t.mock.timers.setTime(0);
    a.completedAt = new Date(1_000_000);
    a.updatedAt = new Date(1_000_000);
    await sleep(30);
    assert.ok(!s.getTasks().some((v) => v.id === a.id));
  } finally {
    s.shutdown();
  }
});
test('execution duration remains nonnegative and excludes queue residence under wall-clock rollback', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 10000 });
  let elapsed = 0;
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false } }, () => elapsed);
  try {
    s.registerAgent(makeAgent('a', ['js']));
    const a = s.submitTask(task('queued', 'js'));
    elapsed = 20;
    s.scheduleTask(a.id);
    assert.equal(a.status, 'assigned');
    elapsed = 57;
    t.mock.timers.setTime(0);
    s.completeTask(a.id, true);
    assert.equal(a.actualDuration, 37);
  } finally {
    s.shutdown();
  }
});
