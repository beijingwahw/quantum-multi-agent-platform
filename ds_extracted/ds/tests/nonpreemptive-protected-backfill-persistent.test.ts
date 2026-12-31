import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  planNonpreemptiveProtectedBackfill,
  type NonpreemptiveProtectedBackfillRequest,
} from '../src/research/nonpreemptive-protected-backfill.js';
import { verifyNonpreemptiveProtectedBackfill } from '../src/research/nonpreemptive-protected-backfill-replay.js';
const demand = (units: number) => [{ resourceId: 'slots', units }];
test('unknown existing release remains occupied and cannot create a speculative high-priority reservation', () => {
  const r: NonpreemptiveProtectedBackfillRequest = {
    nowTick: 0,
    resources: [{ id: 'slots', capacity: 4 }],
    existing: [],
    persistentExisting: [{ id: 'unknown-active', startTick: 0, demand: demand(3) }],
    protectedJob: { id: 'H', releaseTick: 0, durationTicks: 2, deadlineTick: 7, demand: demand(4) },
    backfill: [{ id: 'L', releaseTick: 0, durationTicks: 2, cleanupTicks: 0, demand: demand(1) }],
    maxFeasibilityChecks: 100,
  };
  const e = planNonpreemptiveProtectedBackfill(r);
  assert.equal(e.certificate?.protectedReservation, null);
  assert.equal(e.certificate?.rows[0]?.rejection, 'protected-job-not-reservable');
  assert.equal(
    verifyNonpreemptiveProtectedBackfill(r, e).status,
    'verified-protected-nonpreemptive-backfill',
  );
  const known = {
    ...r,
    persistentExisting: [],
    existing: [{ id: 'known', startTick: 0, endTick: 5, demand: demand(3) }],
  };
  assert.equal(
    planNonpreemptiveProtectedBackfill(known).certificate?.protectedReservation?.startTick,
    5,
  );
  assert.equal(verifyNonpreemptiveProtectedBackfill(known, e).status, 'proof-mismatch');
});
