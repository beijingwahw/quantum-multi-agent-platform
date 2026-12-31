import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeTask } from './helpers/fixtures.js';
const demand = (units: number) => [{ resourceId: 'slots', units }];
test('protected queue audit independently revalidates current scheduler state and rejects stale accepted backfill', () => {
  const scheduler = new QuantumScheduler({
    scheduling: { autoSchedule: false, maxConcurrentTasks: 1 },
  });
  try {
    const h2 = scheduler.submitTask(makeTask('high', 'quantum', 'high')),
      h1 = scheduler.submitTask(makeTask('critical', 'quantum', 'critical')),
      low = scheduler.submitTask(makeTask('low', 'quantum', 'low')),
      medium = scheduler.submitTask(makeTask('medium', 'quantum', 'medium'));
    const r = {
      nowTick: 0,
      resources: [{ id: 'slots', capacity: 4 }],
      existing: [{ id: 'existing', startTick: 0, endTick: 5, demand: demand(3) }],
      protectedJobs: [
        { id: h2.id, releaseTick: 0, durationTicks: 2, deadlineTick: 9, demand: demand(2) },
        { id: h1.id, releaseTick: 0, durationTicks: 2, deadlineTick: 7, demand: demand(4) },
      ],
      backfill: [
        { id: low.id, releaseTick: 0, durationTicks: 4, cleanupTicks: 1, demand: demand(1) },
        { id: medium.id, releaseTick: 0, durationTicks: 4, cleanupTicks: 1, demand: demand(1) },
      ],
      maximumAggregateFeasibilityChecks: 100,
    };
    const e = scheduler.inspectPendingProtectedQueueBackfill(r);
    assert.deepEqual(e.protectedTaskIds, [h1.id, h2.id]);
    assert.deepEqual(e.backfillTaskIds, [medium.id, low.id]);
    assert.deepEqual(
      e.replay.certificate?.protectedReservations.map((x) => [x.id, x.startTick, x.endTick]),
      [
        [h1.id, 5, 7],
        [h2.id, 7, 9],
      ],
    );
    assert.deepEqual(e.replay.certificate?.acceptedBackfillIds, [medium.id]);
    assert.ok(scheduler.getTasks().every((t) => t.status === 'pending'));
    assert.deepEqual(scheduler.checkInvariants(), []);
    const current = scheduler.revalidatePendingProtectedQueueBackfill(r, e);
    assert.equal(current.status, 'revalidated-current-declared-protected-queue');
    assert.deepEqual(current.certificate?.acceptedBackfillIds, [medium.id]);
    assert.equal(
      scheduler.revalidatePendingProtectedQueueBackfill({ ...r, nowTick: 1 }, e).status,
      'protected-queue-revalidation-withheld',
    );
    scheduler.updateTaskStatus(medium.id, 'cancelled');
    assert.equal(
      scheduler.revalidatePendingProtectedQueueBackfill(r, e).status,
      'protected-queue-revalidation-withheld',
    );
    assert.deepEqual(scheduler.checkInvariants(), []);
  } finally {
    scheduler.shutdown();
  }
});
