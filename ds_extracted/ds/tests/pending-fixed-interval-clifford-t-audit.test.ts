import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeAgent, makeTask } from './helpers/fixtures.js';
test('actual scheduler live hard graph derives replayed typed Clifford T demand and leaves tasks pending', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false, maxConcurrentTasks: 1 } });
  try {
    s.registerAgent(makeAgent('a', ['x']));
    const a = s.submitTask(makeTask('A', 'x')),
      b = s.submitTask(makeTask('B', 'x'));
    const r = {
      agentIds: ['a'],
      windows: [
        { taskId: a.id, start: 0, end: 3 },
        { taskId: b.id, start: 1, end: 3 },
      ],
      offers: [
        { taskId: a.id, agentId: 'a', value: 4 },
        { taskId: b.id, agentId: 'a', value: 7 },
      ],
      order: [1, 0],
      maxStates: 1000,
      maxTransitions: 1000,
      maxPairChecks: 100,
      maxConflicts: 100,
      maxReplayWork: 100,
      maxLogicalGates: 1000,
      maxCleanAncillas: 0,
      maxGateReplayWork: 1000,
      maxCliffordTGates: 1000,
      maxScheduledGates: 1000,
      maxTimelineTicks: 1000,
      maxScheduleReplayGates: 1000,
      durations: { h: 1, x: 1, s: 1, sdg: 1, cx: 2, t: 3, tdg: 3 },
    };
    const p = s.inspectPendingFixedIntervalCliffordT(r);
    assert.equal(p.certificate.status, 'scheduled-exact');
    assert.equal(p.replay.status, 'verified-exact-schedule');
    assert.equal(p.replay.certificate?.tCount, 4);
    assert.ok(s.getTasks().every((t) => t.status === 'pending'));
    assert.deepEqual(s.checkInvariants(), []);
    assert.throws(
      () => s.inspectPendingFixedIntervalCliffordT({ ...r, offers: r.offers.slice(1) }),
      /Missing declared/,
    );
  } finally {
    s.shutdown();
  }
});
