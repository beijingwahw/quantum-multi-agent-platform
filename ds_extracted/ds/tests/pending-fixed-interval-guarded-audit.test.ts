import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeAgent, makeTask } from './helpers/fixtures.js';
test('live hard graph guarded sweep binds selected order to exact feasible and optimal probabilities without assignment', () => {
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
      maxStateWork: 1000,
    };
    const p = s.inspectPendingFixedIntervalGuardedSweep(r);
    assert.equal(p.certificate.status, 'certified-exact');
    assert.equal(p.certificate.certificate?.optimum, '7');
    assert.equal(p.certificate.certificate?.optimalProbabilityNumerator, '2');
    assert.equal(p.certificate.certificate?.denominator, '4');
    assert.ok(s.getTasks().every((t) => t.status === 'pending'));
    assert.deepEqual(s.checkInvariants(), []);
    assert.throws(
      () => s.inspectPendingFixedIntervalGuardedSweep({ ...r, order: [1, 1] }),
      /order/,
    );
  } finally {
    s.shutdown();
  }
});
