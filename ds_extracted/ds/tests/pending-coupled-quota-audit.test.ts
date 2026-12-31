import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  QuantumScheduler,
  type PendingCoupledQuotaAuditRequest,
} from '../src/core/quantum-scheduler.js';
import { makeAgent, makeTask } from './helpers/fixtures.js';
test('live coupled quota audit reuses current hard graph and declared pair welfare without dispatch', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  try {
    for (const id of ['a', 'b']) s.registerAgent(makeAgent(id, ['common']));
    const t0 = s.submitTask(makeTask('first', 'common')),
      t1 = s.submitTask(makeTask('second', 'common'));
    const request: PendingCoupledQuotaAuditRequest = {
      taskIds: [t0.id, t1.id],
      quotas: [{ color: 'reserve', minimumUnits: 1 }],
      objective: 'strict-quotas',
      maxNodes: 100,
      maxWork: 1000,
      offers: [
        { taskId: t0.id, agentId: 'a', welfare: 10, color: 'reserve', quotaUnits: 1 },
        { taskId: t0.id, agentId: 'b', welfare: 0, color: 'reserve', quotaUnits: 1 },
        { taskId: t1.id, agentId: 'a', welfare: 0, color: null, quotaUnits: 0 },
        { taskId: t1.id, agentId: 'b', welfare: 10, color: null, quotaUnits: 0 },
      ],
      couplings: [
        {
          firstTaskId: t0.id,
          firstAgentId: 'b',
          secondTaskId: t1.id,
          secondAgentId: 'a',
          welfare: 30,
        },
      ],
    };
    const report = s.inspectPendingCoupledQuotaAdmission(request);
    assert.equal(report.certificate.status, 'optimal-strict-quota');
    assert.equal(report.certificate.assignment?.welfareNumerator, (30n << 1074n).toString());
    assert.deepEqual(
      report.certificate.assignment?.pairs.map((p) => p.agent),
      ['b', 'a'],
    );
    const additive = s.inspectPendingColoredQuotaAdmission({
      ...request,
      maxStates: 100,
      maxTransitions: 100,
    });
    assert.deepEqual(
      additive.certificate.assignment?.pairs.map((p) => p.agent),
      ['a', 'b'],
    );
    assert.equal(report.eligiblePairs, additive.eligiblePairs);
    assert.throws(
      () =>
        s.inspectPendingCoupledQuotaAdmission({
          ...request,
          couplings: [...request.couplings, ...request.couplings],
        }),
      /Duplicate/,
    );
    assert.throws(
      () =>
        s.inspectPendingCoupledQuotaAdmission({
          ...request,
          couplings: [{ ...request.couplings[0]!, secondAgentId: 'b' }],
        }),
      /coassignable/,
    );
    assert.throws(
      () => s.inspectPendingCoupledQuotaAdmission({ ...request, offers: request.offers.slice(1) }),
      /Missing declared quota/,
    );
    assert.deepEqual([t0.status, t1.status], ['pending', 'pending']);
    assert.deepEqual(s.checkInvariants(), []);
  } finally {
    s.shutdown();
  }
});
