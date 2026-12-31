import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import type { FiniteHybridLinkServiceRequest } from '../src/research/finite-hybrid-link-service-plan.js';
import { makeTask } from './helpers/fixtures.js';
test('actual highest ready task policy binds declared full reservation, settlement and original ready tier', () => {
  const model: FiniteHybridLinkServiceRequest = {
    horizon: 2,
    capacity: 4,
    initialBalance: 4,
    maxRationalBits: 256,
    maximumWork: 100000,
    accounting: 'settled',
    allowedRetryCaps: [2, 4],
    grants: [{ amount: 0, weight: '1' }],
    workloads: [
      {
        id: 'x',
        weight: '1',
        actions: [
          {
            id: 'local',
            retryCap: null,
            reservation: 0,
            outcomes: [
              { issuedAttempts: 0, weight: '1', lossNumerator: '1', lossDenominator: '1' },
            ],
          },
          {
            id: 'remote4',
            retryCap: 4,
            reservation: 4,
            outcomes: [
              { issuedAttempts: 1, weight: '1', lossNumerator: '0', lossDenominator: '1' },
            ],
          },
          {
            id: 'remote2',
            retryCap: 2,
            reservation: 2,
            outcomes: [
              { issuedAttempts: 1, weight: '1', lossNumerator: '1', lossDenominator: '4' },
            ],
          },
        ],
      },
    ],
  };
  const scheduler = new QuantumScheduler({
    scheduling: { autoSchedule: false, maxConcurrentTasks: 1 },
  });
  try {
    const high = scheduler.submitTask(makeTask('link-high', 'quantum', 'critical')),
      low = scheduler.submitTask(makeTask('link-low', 'quantum', 'low')),
      input = { model, workloadId: 'x', maximumImmediateReservation: 4 };
    assert.throws(
      () => scheduler.inspectPendingHybridLinkServicePolicy(low.id, input),
      /below the current highest/,
    );
    const p = scheduler.inspectPendingHybridLinkServicePolicy(high.id, input);
    assert.equal(p.selectedAction?.id, 'remote4');
    assert.equal(p.admittedOnDeclaredModel, true);
    const rec = scheduler.revalidatePendingHybridLinkServicePolicy(high.id, input, p);
    assert.equal(rec.certificate?.fullRequiredReservation, 4);
    assert.equal(rec.certificate?.actualLedgerReserved, false);
    const blocked = scheduler.inspectPendingHybridLinkServicePolicy(high.id, {
      ...input,
      maximumImmediateReservation: 3,
    });
    assert.equal(blocked.admittedOnDeclaredModel, true);
    assert.equal(blocked.selectedAction?.id, 'remote2');
    assert.equal(blocked.certificate.certificate?.observedEntry?.value.loss.numerator, '1');
    assert.equal(
      scheduler.revalidatePendingHybridLinkServicePolicy(
        high.id,
        { ...input, model: { ...model, initialBalance: 3 } },
        p,
      ).certificate,
      null,
    );
    scheduler.submitTask(makeTask('link-new', 'quantum', 'critical'));
    assert.equal(
      scheduler.revalidatePendingHybridLinkServicePolicy(high.id, input, p).certificate,
      null,
    );
    assert.ok(scheduler.getTasks().every((x) => x.status === 'pending'));
    assert.deepEqual(scheduler.checkInvariants(), []);
  } finally {
    scheduler.shutdown();
  }
});
