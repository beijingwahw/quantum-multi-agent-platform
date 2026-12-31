import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  planNonpreemptiveProtectedBackfill,
  type NonpreemptiveProtectedBackfillRequest,
} from '../src/research/nonpreemptive-protected-backfill.js';
import { verifyNonpreemptiveProtectedBackfill } from '../src/research/nonpreemptive-protected-backfill-replay.js';
const demand = (units: number) => [{ resourceId: 'entangling-slots', units }];
const base: NonpreemptiveProtectedBackfillRequest = {
  nowTick: 0,
  resources: [{ id: 'entangling-slots', capacity: 4 }],
  existing: [{ id: 'existing', startTick: 0, endTick: 5, demand: demand(3) }],
  protectedJob: { id: 'H', releaseTick: 0, durationTicks: 2, deadlineTick: 7, demand: demand(4) },
  backfill: [],
  maxFeasibilityChecks: 100,
};
test('protected high-priority earliest reservation permits half-open cleanup at 5 but refuses low-priority cleanup extending to 6', () => {
  for (const cleanupTicks of [0, 1, 2]) {
    const r = {
      ...base,
      backfill: [{ id: 'L', releaseTick: 0, durationTicks: 4, cleanupTicks, demand: demand(1) }],
    };
    const e = planNonpreemptiveProtectedBackfill(r);
    assert.deepEqual(e.certificate?.protectedReservation, {
      id: 'H',
      startTick: 5,
      endTick: 7,
      demand: demand(4),
    });
    assert.equal(e.certificate?.rows[0]?.admitted, cleanupTicks < 2);
    assert.equal(
      verifyNonpreemptiveProtectedBackfill(r, e).status,
      'verified-protected-nonpreemptive-backfill',
    );
  }
  const unknown = {
    ...base,
    backfill: [
      { id: 'L', releaseTick: 0, durationTicks: 4, cleanupTicks: null, demand: demand(1) },
    ],
  };
  const e = planNonpreemptiveProtectedBackfill(unknown);
  assert.equal(e.certificate?.rows[0]?.rejection, 'unknown-execution-or-cleanup-bound');
  assert.equal(
    verifyNonpreemptiveProtectedBackfill(unknown, e).status,
    'verified-protected-nonpreemptive-backfill',
  );
  const late = {
    ...base,
    protectedJob: { ...base.protectedJob, deadlineTick: 6 },
    backfill: unknown.backfill,
  };
  assert.equal(planNonpreemptiveProtectedBackfill(late).certificate?.protectedReservation, null);
});
test('cumulative low-priority backfills share original global capacity without moving protected interval, and cap exhaustion withholds all', () => {
  const r = {
    ...base,
    resources: [...base.resources, { id: 'transport', capacity: 1 }],
    backfill: [
      {
        id: 'first',
        releaseTick: 0,
        durationTicks: 4,
        cleanupTicks: 1,
        demand: [...demand(1), { resourceId: 'transport', units: 1 }],
      },
      {
        id: 'second',
        releaseTick: 0,
        durationTicks: 1,
        cleanupTicks: 0,
        demand: [{ resourceId: 'transport', units: 1 }],
      },
    ],
  };
  const e = planNonpreemptiveProtectedBackfill(r);
  assert.deepEqual(e.certificate?.acceptedBackfillIds, ['first']);
  assert.equal(
    verifyNonpreemptiveProtectedBackfill(r, e).status,
    'verified-protected-nonpreemptive-backfill',
  );
  assert.equal(
    planNonpreemptiveProtectedBackfill({ ...r, maxFeasibilityChecks: 1 }).certificate,
    null,
  );
  assert.ok(e.certificate);
  const forged = {
    ...e,
    certificate: { ...e.certificate, acceptedBackfillIds: ['first', 'second'] },
  };
  assert.equal(verifyNonpreemptiveProtectedBackfill(r, forged).status, 'proof-mismatch');
});
