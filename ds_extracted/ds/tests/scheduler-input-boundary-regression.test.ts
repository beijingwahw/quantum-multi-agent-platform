import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QuantumScheduler, type QuantumSchedulerConfig } from '../src/core/quantum-scheduler.js';
import type { TaskPriority } from '../src/types/quantum-types.js';
import { makeAgent, makeTask } from './helpers/fixtures.js';
test('invalid runtime priority cannot produce an unreachable pending bucket', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  try {
    assert.throws(
      () => s.submitTask(makeTask('invalid', 'js', 'urgent' as TaskPriority)),
      /priority/,
    );
    assert.equal(s.getTasks().length, 0);
    assert.deepEqual(s.checkInvariants(), []);
  } finally {
    s.shutdown();
  }
});
test('invalid numeric task metadata is rejected before publication', () => {
  const s = new QuantumScheduler({});
  try {
    for (const value of [NaN, Infinity, -1]) {
      const task = makeTask('invalid', 'js');
      assert.throws(() => s.submitTask({ ...task, estimatedDuration: value }), /duration/i);
      assert.throws(() => s.submitTask({ ...task, actualDuration: value }), /duration/i);
      assert.throws(
        () =>
          s.submitTask({ ...task, requirements: [{ ...task.requirements[0]!, weight: value }] }),
        /weight/i,
      );
    }
    const task = makeTask('overflow', 'js');
    const req = { ...task.requirements[0]!, weight: Number.MAX_VALUE };
    assert.throws(() => s.submitTask({ ...task, requirements: [req, req] }), /weight/i);
    assert.equal(s.getTasks().length, 0);
  } finally {
    s.shutdown();
  }
});
test('invalid loads are rejected atomically and live corruption is not solver evidence', () => {
  const s = new QuantumScheduler({});
  try {
    for (const load of [NaN, Infinity, -0.1, 101]) {
      assert.throws(() => s.registerAgent(makeAgent('bad', ['js'], { load })), /load/i);
      assert.equal(s.getAgents().length, 0);
    }
    const a = makeAgent('good', ['js']);
    s.registerAgent(a);
    assert.throws(() => s.updateAgent({ id: 'good', load: NaN }), /load/i);
    assert.equal(s.getAgents()[0]!.load, 0);
    a.load = NaN;
    const t = s.submitTask(makeTask('corrupt', 'js'));
    assert.equal(t.status, 'pending');
    assert.equal(s.scheduleBatchQuantum().assigned, 0);
    assert.equal(s.getSchedulingHistory().length, 0);
  } finally {
    s.shutdown();
  }
});
test('invalid scheduler limits are rejected before starting an interval', () => {
  const bad: QuantumSchedulerConfig[] = [
    { scheduling: { maxConcurrentTasks: NaN } },
    { scheduling: { maxConcurrentTasks: -1 } },
    { scheduling: { maxHistorySize: Infinity } },
    { scheduling: { sweepInterval: 0 } },
    { scheduling: { sweepInterval: 2 ** 31 } },
    { scheduling: { taskTimeout: NaN } },
    { scheduling: { pendingTimeoutMs: -1 } },
    { performance: { retentionMs: NaN } },
    { performance: { retentionDays: Number.MAX_VALUE } },
  ];
  for (const config of bad)
    assert.throws(() => {
      const s = new QuantumScheduler(config);
      s.shutdown();
    }, /invalid scheduler/i);
});
test('explicit zero caps and disabled retention remain legal; caller config mutation cannot bypass cap', () => {
  const config: QuantumSchedulerConfig = {
    scheduling: { maxConcurrentTasks: 0, maxHistorySize: 0, pendingTimeoutMs: 0 },
    performance: { retentionMs: 0 },
  };
  const s = new QuantumScheduler(config);
  try {
    config.scheduling!.maxConcurrentTasks = NaN;
    s.registerAgent(makeAgent('a', ['js']));
    const t = s.submitTask(makeTask('blocked', 'js'));
    assert.equal(t.status, 'pending');
    assert.equal(s.scheduleBatchQuantum().assigned, 0);
  } finally {
    s.shutdown();
  }
});

test('malformed runtime collections and enum values cannot leave partially indexed agents or tasks', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  try {
    const agent = makeAgent('agent', ['js']);
    for (const invalid of [
      { ...agent, state: 'invalid' as typeof agent.state },
      { ...agent, capabilities: [1 as unknown as string] },
      { ...agent, quantumEntanglement: [1 as unknown as string] },
    ])
      assert.throws(() => s.registerAgent(invalid), /Invalid agent/);
    assert.deepEqual(s.getAgents(), []);
    const task = makeTask('invalid', 'js');
    for (const invalid of [
      { ...task, name: 1 as unknown as string },
      { ...task, dependencies: [1 as unknown as string] },
      { ...task, requirements: null as unknown as typeof task.requirements },
      { ...task, requirements: [null as unknown as (typeof task.requirements)[number]] },
    ])
      assert.throws(() => s.submitTask(invalid), /Invalid task/);
    assert.deepEqual(s.getTasks(), []);
    assert.throws(
      () => new QuantumScheduler({ scheduling: { quantumAlgorithm: 'invalid' as never } }),
      /quantumAlgorithm/,
    );
  } finally {
    s.shutdown();
  }
});
