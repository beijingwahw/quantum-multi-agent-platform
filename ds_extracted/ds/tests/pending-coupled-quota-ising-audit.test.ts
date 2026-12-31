import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  QuantumScheduler,
  type PendingCoupledQuotaIsingAuditRequest,
} from '../src/core/quantum-scheduler.js';
import { makeAgent, makeTask } from './helpers/fixtures.js';
test('actual scheduler strict quota Ising compiler binds current live eligibility and declared radius without dispatch', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  try {
    for (const id of ['a', 'b']) s.registerAgent(makeAgent(id, ['common']));
    const t = s.submitTask(makeTask('reserve', 'common'));
    const r: PendingCoupledQuotaIsingAuditRequest = {
      taskIds: [t.id],
      quotas: [{ color: 'reserve', minimumUnits: 1 }],
      objective: 'strict-quotas',
      maxNodes: 100,
      maxWork: 1000,
      offers: [
        { taskId: t.id, agentId: 'a', welfare: 5, color: null, quotaUnits: 0 },
        { taskId: t.id, agentId: 'b', welfare: 1, color: 'reserve', quotaUnits: 2 },
      ],
      couplings: [],
      maxVariables: 16,
      maxCompileWork: 10000,
      declaredUniformRadius: 0.0625,
    };
    const compiled = s.inspectPendingCoupledQuotaIsingAdmission(r);
    assert.equal(compiled.certificate.status, 'certified');
    assert.equal(compiled.eligibilityChecks, 2);
    assert.equal(compiled.certificate.model?.baseVariables, 2);
    assert.equal(compiled.certificate.model?.variables, 3);
    assert.equal(
      s.inspectPendingCoupledQuotaIsingAdmission({ ...r, declaredUniformRadius: 0.125 }).certificate
        .status,
      'declared-radius-not-certified',
    );
    assert.throws(
      () => s.inspectPendingCoupledQuotaIsingAdmission({ ...r, offers: r.offers.slice(1) }),
      /Missing declared quota/,
    );
    assert.equal(t.status, 'pending');
    assert.deepEqual(s.checkInvariants(), []);
  } finally {
    s.shutdown();
  }
});
