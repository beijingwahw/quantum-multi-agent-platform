import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeTask } from './helpers/fixtures.js';
const demand = (units: number) => [{ resourceId: 'entangling-slots', units }];
test('actual pending priority and current spare concurrency bind conservative protected backfill with cleanup and no dispatch', () => {
  const scheduler = new QuantumScheduler({
    scheduling: { autoSchedule: false, maxConcurrentTasks: 1 },
  });
  try {
    const high = scheduler.submitTask(makeTask('high', 'quantum', 'critical')),
      low = scheduler.submitTask(makeTask('low', 'quantum', 'low')),
      peer = scheduler.submitTask(makeTask('peer', 'quantum', 'critical'));
    const r = {
      nowTick: 0,
      resources: [{ id: 'entangling-slots', capacity: 4 }],
      existing: [{ id: 'physical-existing', startTick: 0, endTick: 5, demand: demand(3) }],
      protectedJob: {
        id: high.id,
        releaseTick: 0,
        durationTicks: 2,
        deadlineTick: 7,
        demand: demand(4),
      },
      backfill: [
        { id: low.id, releaseTick: 0, durationTicks: 4, cleanupTicks: 1, demand: demand(1) },
      ],
      maxFeasibilityChecks: 100,
    };
    const p = scheduler.inspectPendingProtectedBackfill(r);
    assert.equal(p.spareConcurrency, 1);
    assert.equal(p.certificate.certificate?.protectedReservation?.startTick, 5);
    assert.deepEqual(p.replay.certificate?.acceptedBackfillIds, [low.id]);
    const conflict = { ...r, backfill: [{ ...r.backfill[0]!, cleanupTicks: 2 }] };
    assert.deepEqual(
      scheduler.inspectPendingProtectedBackfill(conflict).replay.certificate?.acceptedBackfillIds,
      [],
    );
    assert.throws(
      () =>
        scheduler.inspectPendingProtectedBackfill({
          ...r,
          backfill: [{ ...r.backfill[0]!, id: peer.id }],
        }),
      /strictly lower/,
    );
    assert.ok(scheduler.getTasks().every((t) => t.status === 'pending'));
    assert.deepEqual(scheduler.checkInvariants(), []);
  } finally {
    scheduler.shutdown();
  }
});
