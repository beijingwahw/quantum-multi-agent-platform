import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeAgent, makeTask } from './helpers/fixtures.js';
test('actual scheduler quota inspection uses current ready/available capability graph and never assigns pending work', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  try {
    for (const id of ['a', 'b']) s.registerAgent(makeAgent(id, ['common']));
    const t0 = s.submitTask(makeTask('first', 'common')),
      t1 = s.submitTask(makeTask('second', 'common'));
    const request = {
      taskIds: [t0.id, t1.id],
      quotas: [{ color: 'reserved', minimumUnits: 1 }],
      objective: 'strict-quotas' as const,
      maxStates: 1000,
      maxTransitions: 1000,
      offers: [
        { taskId: t0.id, agentId: 'a', welfare: 10, color: null, quotaUnits: 0 },
        { taskId: t0.id, agentId: 'b', welfare: 1, color: 'reserved', quotaUnits: 1 },
        { taskId: t1.id, agentId: 'a', welfare: 1, color: 'reserved', quotaUnits: 1 },
        { taskId: t1.id, agentId: 'b', welfare: 10, color: null, quotaUnits: 0 },
      ],
    };
    const report = s.inspectPendingColoredQuotaAdmission(request);
    assert.equal(report.certificate.status, 'optimal-strict-quota');
    assert.deepEqual(report.certificate.assignment?.pairs, [
      { task: t0.id, agent: 'b' },
      { task: t1.id, agent: 'a' },
    ]);
    assert.equal(report.eligibilityChecks, 4);
    assert.equal(t0.status, 'pending');
    assert.equal(t1.status, 'pending');
    assert.throws(
      () => s.inspectPendingColoredQuotaAdmission({ ...request, offers: request.offers.slice(1) }),
      /Missing declared quota/,
    );
    assert.deepEqual(s.checkInvariants(), []);
  } finally {
    s.shutdown();
  }
});
