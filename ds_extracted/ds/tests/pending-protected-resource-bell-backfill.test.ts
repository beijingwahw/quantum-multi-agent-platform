import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeTask } from './helpers/fixtures.js';
import type { ProtectedResourceBellBackfillMenuRequest } from '../src/core/qpu/protected-resource-bell-backfill-menu.js';
const demand = (units: number) => [{ resourceId: 'slots', units }];
test('actual scheduler joint priority resource and Bell menu refuses lower job stealing protected pair without changing lifecycle', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false, maxConcurrentTasks: 1 } });
  try {
    const high = s.submitTask(makeTask('high', 'quantum', 'critical')),
      middle = s.submitTask(makeTask('middle', 'quantum', 'medium')),
      low = s.submitTask(makeTask('low', 'quantum', 'low'));
    const source = (communicationQubit: string) => ({
      communicationQubit,
      horizonTicks: 10,
      trace: {
        lanes: 2,
        backgroundSlots: 2,
        finalAdmissionLimit: 1,
        attemptNumerator: 0,
        attemptDenominator: 1,
        decisionTickets: [],
        events: [
          {
            kind: 'arrival' as const,
            tick: 0,
            lane: 0,
            slot: 0,
            pair: { id: 'pair', expiresAt: 10 },
          },
        ],
        maxWork: 1000,
      },
    });
    const r: ProtectedResourceBellBackfillMenuRequest = {
      queue: {
        nowTick: 0,
        resources: [{ id: 'slots', capacity: 4 }],
        existing: [{ id: 'existing', startTick: 0, endTick: 5, demand: demand(3) }],
        protectedJobs: [
          { id: 'H', releaseTick: 0, durationTicks: 2, deadlineTick: 7, demand: demand(4) },
        ],
        backfill: [
          { id: 'L1', releaseTick: 0, durationTicks: 4, cleanupTicks: 1, demand: demand(1) },
          { id: 'L2', releaseTick: 0, durationTicks: 4, cleanupTicks: 1, demand: demand(1) },
        ],
        maximumAggregateFeasibilityChecks: 100,
      },
      sources: [source('C'), source('D')],
      jobBellDemands: [
        { jobId: 'H', demands: [{ id: 'high', channelId: 'C', offsetTicks: 0 }] },
        { jobId: 'L1', demands: [{ id: 'low-c', channelId: 'C', offsetTicks: 0 }] },
        { jobId: 'L2', demands: [{ id: 'low-d', channelId: 'D', offsetTicks: 0 }] },
      ],
      candidates: [
        { id: 'none', backfillIds: [] },
        { id: 'bad-pair', backfillIds: ['L1'] },
        { id: 'good', backfillIds: ['L2'] },
        { id: 'both', backfillIds: ['L1', 'L2'] },
      ],
      objective: 'maximum-count',
      matchingCaps: { maximumEdgeChecks: 1000, maximumMatchingWork: 10000 },
      sourceWorkPerCandidate: 2000,
      maximumAggregateFeasibilityChecks: 400,
      maximumAggregateSourceWork: 8000,
      maximumAggregateEdgeChecks: 4000,
      maximumAggregateMatchingWork: 40000,
    };

    const ids = (id: string) => (id === 'H' ? high.id : id === 'L1' ? middle.id : low.id);
    const model = {
      ...r,
      queue: {
        ...r.queue,
        protectedJobs: r.queue.protectedJobs.map((x) => ({ ...x, id: ids(x.id) })),
        backfill: r.queue.backfill.map((x) => ({ ...x, id: ids(x.id) })),
      },
      jobBellDemands: r.jobBellDemands.map((x) => ({ ...x, jobId: ids(x.jobId) })),
      candidates: r.candidates.map((x) => ({ ...x, backfillIds: x.backfillIds.map(ids) })),
    };
    const e = s.inspectPendingProtectedResourceBellBackfillMenu(model);
    assert.deepEqual(e.protectedTaskIds, [high.id]);
    assert.deepEqual(e.backfillTaskIds, [middle.id, low.id]);
    assert.equal(e.replay.certificate?.selectedId, 'good');
    assert.ok(s.getTasks().every((t) => t.status === 'pending'));
    assert.deepEqual(s.checkInvariants(), []);
    assert.equal(
      s.revalidatePendingProtectedResourceBellBackfillMenu(model, e).status,
      'revalidated-current-declared-protected-resource-Bell-menu',
    );
    const tampered = structuredClone(e);
    if (!tampered.replay.certificate) throw new Error('Missing fixture proof');
    tampered.replay.certificate.artifactDigest = 'forged';
    assert.equal(
      s.revalidatePendingProtectedResourceBellBackfillMenu(model, tampered).status,
      'protected-resource-Bell-menu-revalidation-withheld',
    );
    const changed = {
      ...model,
      sources: model.sources.map((source, i) =>
        i === 1 ? { ...source, horizonTicks: 11 } : source,
      ),
    };
    assert.equal(
      s.revalidatePendingProtectedResourceBellBackfillMenu(changed, e).status,
      'protected-resource-Bell-menu-revalidation-withheld',
    );
    s.submitTask(makeTask('new-critical', 'quantum', 'critical'));
    assert.throws(
      () => s.inspectPendingProtectedResourceBellBackfillMenu(model),
      /omitted a ready task/,
    );
    assert.equal(
      s.revalidatePendingProtectedResourceBellBackfillMenu(model, e).status,
      'protected-resource-Bell-menu-revalidation-withheld',
    );
    assert.ok(s.getTasks().every((t) => t.status === 'pending'));
    assert.deepEqual(s.checkInvariants(), []);
  } finally {
    s.shutdown();
  }
});
