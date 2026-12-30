import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  QuantumScheduler,
  type PendingCoupledQuotaIsingCensusRequest,
} from '../src/core/quantum-scheduler.js';
import { makeAgent, makeTask } from './helpers/fixtures.js';
test('explicit live fixed-reference quota Ising census admits stronger declared radius on same snapshot, not silent fallback', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  try {
    for (const id of ['a', 'b']) s.registerAgent(makeAgent(id, ['common']));
    const t = s.submitTask(makeTask('reserve', 'common'));
    const r: PendingCoupledQuotaIsingCensusRequest = {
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
      declaredUniformRadius: 0.125,
      maxCensusStates: 100,
      maxCensusWork: 10000,
    };
    const coarse = s.inspectPendingCoupledQuotaIsingAdmission(r);
    assert.equal(coarse.certificate.status, 'declared-radius-not-certified');
    const result = s.inspectPendingCoupledQuotaIsingRadiusCensus(r);
    assert.equal(result.certificate.status, 'certified');
    assert.equal(
      result.certificate.model?.digest,
      coarse.certificate.proof?.sourceRoundedModelDigest,
    );
    assert.equal(result.certificate.proof?.statesVisited, 8);
    assert.equal(
      s.inspectPendingCoupledQuotaIsingRadiusCensus({ ...r, maxCensusStates: 1 }).certificate
        .status,
      'census-budget-exhausted',
    );
    assert.equal(t.status, 'pending');
    assert.deepEqual(s.checkInvariants(), []);
  } finally {
    s.shutdown();
  }
});
