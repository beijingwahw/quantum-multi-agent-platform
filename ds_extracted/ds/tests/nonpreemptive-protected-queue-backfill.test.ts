import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  planNonpreemptiveProtectedQueueBackfill,
  type NonpreemptiveProtectedQueueBackfillRequest,
} from '../src/research/nonpreemptive-protected-queue-backfill.js';
import { verifyNonpreemptiveProtectedQueueBackfill } from '../src/research/nonpreemptive-protected-queue-backfill-replay.js';
const demand = (units: number) => [{ resourceId: 'slots', units }];
test('ordered queue reserves all higher-priority jobs before lower cleanup admission and withholds if any protected deadline fails', () => {
  const r: NonpreemptiveProtectedQueueBackfillRequest = {
    nowTick: 0,
    resources: [{ id: 'slots', capacity: 4 }],
    existing: [{ id: 'existing', startTick: 0, endTick: 5, demand: demand(3) }],
    protectedJobs: [
      { id: 'H1', releaseTick: 0, durationTicks: 2, deadlineTick: 7, demand: demand(4) },
      { id: 'H2', releaseTick: 0, durationTicks: 2, deadlineTick: 9, demand: demand(2) },
    ],
    backfill: [{ id: 'L', releaseTick: 0, durationTicks: 4, cleanupTicks: 1, demand: demand(1) }],
    maximumAggregateFeasibilityChecks: 100,
  };
  const e = planNonpreemptiveProtectedQueueBackfill(r);
  assert.deepEqual(
    e.certificate?.protectedReservations.map((x) => [x.id, x.startTick, x.endTick]),
    [
      ['H1', 5, 7],
      ['H2', 7, 9],
    ],
  );
  assert.deepEqual(e.certificate?.acceptedBackfillIds, ['L']);
  assert.equal(
    verifyNonpreemptiveProtectedQueueBackfill(r, e).status,
    'verified-protected-reservation-queue-backfill',
  );
  const late = {
    ...r,
    protectedJobs: [r.protectedJobs[0]!, { ...r.protectedJobs[1]!, deadlineTick: 8 }],
  };
  const f = planNonpreemptiveProtectedQueueBackfill(late);
  assert.equal(f.certificate?.failedProtectedJobId, 'H2');
  assert.deepEqual(f.certificate?.acceptedBackfillIds, []);
  assert.equal(
    verifyNonpreemptiveProtectedQueueBackfill(late, f).status,
    'verified-protected-reservation-queue-backfill',
  );
  assert.equal(
    planNonpreemptiveProtectedQueueBackfill({ ...r, maximumAggregateFeasibilityChecks: 1 })
      .certificate,
    null,
  );
});
