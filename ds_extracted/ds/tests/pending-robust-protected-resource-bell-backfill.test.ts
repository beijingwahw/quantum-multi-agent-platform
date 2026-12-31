import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RobustProtectedResourceBellBackfillMenuRequest } from '../src/core/qpu/robust-protected-resource-bell-backfill-menu.js';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeTask } from './helpers/fixtures.js';
const demand = (units: number) => [{ resourceId: 'slots', units }];
const source = (communicationQubit: string, tick = 0) => ({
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
      { kind: 'arrival' as const, tick, lane: 0, slot: 0, pair: { id: 'pair', expiresAt: 10 } },
    ],
    maxWork: 1000,
  },
});
const r: RobustProtectedResourceBellBackfillMenuRequest = {
  common: {
    queue: {
      nowTick: 0,
      resources: [{ id: 'slots', capacity: 4 }],
      existing: [{ id: 'existing', startTick: 0, endTick: 5, demand: demand(3) }],
      protectedJobs: [
        { id: 'H', releaseTick: 0, durationTicks: 2, deadlineTick: 7, demand: demand(4) },
      ],
      backfill: ['A', 'B', 'E'].map((id) => ({
        id,
        releaseTick: 0,
        durationTicks: 4,
        cleanupTicks: 1,
        demand: demand(1),
      })),
      maximumAggregateFeasibilityChecks: 100,
    },
    jobBellDemands: [
      { jobId: 'H', demands: [{ id: 'high', channelId: 'C', offsetTicks: 0 }] },
      ...['A', 'B', 'E'].map((id) => ({
        jobId: id,
        demands: [{ id: 'low-' + id, channelId: id, offsetTicks: 0 }],
      })),
    ],
    candidates: [
      { id: 'none', backfillIds: [] },
      ...['A', 'B', 'E'].map((id) => ({ id, backfillIds: [id] })),
    ],
    objective: 'maximum-count',
    matchingCaps: { maximumEdgeChecks: 1000, maximumMatchingWork: 10000 },
    sourceWorkPerCandidate: 4000,
    maximumAggregateFeasibilityChecks: 400,
    maximumAggregateSourceWork: 16000,
    maximumAggregateEdgeChecks: 4000,
    maximumAggregateMatchingWork: 40000,
  },
  scenarios: [
    { id: 'first', sources: [source('C'), source('A'), source('B', 1), source('E')] },
    { id: 'second', sources: [source('C'), source('A', 1), source('B'), source('E')] },
  ],
  maximumAllScenarioFeasibilityChecks: 800,
  maximumAllScenarioSourceWork: 32000,
  maximumAllScenarioEdgeChecks: 8000,
  maximumAllScenarioMatchingWork: 80000,
};

test('actual scheduler robust subset uses complete live protected tiers and withholds changed scenario snapshots', () => {
  const scheduler = new QuantumScheduler({
    scheduling: { autoSchedule: false, maxConcurrentTasks: 1 },
  });
  try {
    const high = scheduler.submitTask(makeTask('high', 'quantum', 'critical')),
      a = scheduler.submitTask(makeTask('a', 'quantum', 'medium')),
      b = scheduler.submitTask(makeTask('b', 'quantum', 'low')),
      e = scheduler.submitTask(makeTask('e', 'quantum', 'low'));
    const ids = new Map([
        ['H', high.id],
        ['A', a.id],
        ['B', b.id],
        ['E', e.id],
      ]),
      id = (x: string) => ids.get(x)!;
    const model = {
      ...r,
      common: {
        ...r.common,
        queue: {
          ...r.common.queue,
          protectedJobs: r.common.queue.protectedJobs.map((x) => ({ ...x, id: id(x.id) })),
          backfill: r.common.queue.backfill.map((x) => ({ ...x, id: id(x.id) })),
        },
        jobBellDemands: r.common.jobBellDemands.map((x) => ({ ...x, jobId: id(x.jobId) })),
        candidates: r.common.candidates.map((x) => ({ ...x, backfillIds: x.backfillIds.map(id) })),
      },
    };
    const p = scheduler.inspectPendingRobustProtectedResourceBellBackfillMenu(model);
    assert.deepEqual(p.protectedTaskIds, [high.id]);
    assert.equal(p.replay.certificate?.selectedId, 'E');
    assert.equal(
      scheduler.revalidatePendingRobustProtectedResourceBellBackfillMenu(model, p).status,
      'revalidated-current-declared-robust-protected-resource-Bell-menu',
    );
    assert.equal(
      scheduler.revalidatePendingRobustProtectedResourceBellBackfillMenu(
        { ...model, scenarios: [model.scenarios[0]!] },
        p,
      ).status,
      'robust-protected-resource-Bell-revalidation-withheld',
    );
    scheduler.submitTask(makeTask('new critical', 'quantum', 'critical'));
    assert.equal(
      scheduler.revalidatePendingRobustProtectedResourceBellBackfillMenu(model, p).status,
      'robust-protected-resource-Bell-revalidation-withheld',
    );
    assert.ok(scheduler.getTasks().every((t) => t.status === 'pending'));
    assert.deepEqual(scheduler.checkInvariants(), []);
  } finally {
    scheduler.shutdown();
  }
});
