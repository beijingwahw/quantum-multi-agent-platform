import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RobustNonanticipativeProtectedBellMenuRequest } from '../src/core/qpu/robust-nonanticipative-protected-bell-menu.js';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeTask } from './helpers/fixtures.js';
const demand = (units: number) => [{ resourceId: 'slots', units }];
const source = (a: number, b: number, includeC: boolean) => ({
  communicationQubit: 'channel',
  horizonTicks: 10,
  trace: {
    lanes: 3,
    backgroundSlots: 2,
    finalAdmissionLimit: 1,
    attemptNumerator: 0,
    attemptDenominator: 1,
    decisionTickets: [],
    events: [
      { id: 'A', expiresAt: a },
      { id: 'B', expiresAt: b },
      ...(includeC ? [{ id: 'C', expiresAt: 1 }] : []),
    ].map((pair, lane) => ({ kind: 'arrival' as const, tick: 0, lane, slot: 0, pair })),
    maxWork: 1000,
  },
});
const r: RobustNonanticipativeProtectedBellMenuRequest = {
  robust: {
    common: {
      queue: {
        nowTick: 0,
        resources: [{ id: 'slots', capacity: 4 }],
        existing: [{ id: 'existing', startTick: 0, endTick: 5, demand: demand(3) }],
        protectedJobs: [
          { id: 'H', releaseTick: 0, durationTicks: 2, deadlineTick: 7, demand: demand(4) },
        ],
        backfill: [
          { id: 'L', releaseTick: 0, durationTicks: 4, cleanupTicks: 1, demand: demand(1) },
        ],
        maximumAggregateFeasibilityChecks: 100,
      },
      jobBellDemands: [
        { jobId: 'H', demands: [{ id: 'high', channelId: 'channel', offsetTicks: 0 }] },
        { jobId: 'L', demands: [{ id: 'low', channelId: 'channel', offsetTicks: 0 }] },
      ],
      candidates: [
        { id: 'none', backfillIds: [] },
        { id: 'low', backfillIds: ['L'] },
      ],
      objective: 'maximum-count',
      matchingCaps: { maximumEdgeChecks: 1000, maximumMatchingWork: 10000 },
      sourceWorkPerCandidate: 1000,
      maximumAggregateFeasibilityChecks: 200,
      maximumAggregateSourceWork: 2000,
      maximumAggregateEdgeChecks: 2000,
      maximumAggregateMatchingWork: 20000,
    },
    scenarios: [
      { id: 'one', sources: [source(8, 1, false)] },
      { id: 'two', sources: [source(1, 8, false)] },
    ],
    maximumAllScenarioFeasibilityChecks: 400,
    maximumAllScenarioSourceWork: 4000,
    maximumAllScenarioEdgeChecks: 4000,
    maximumAllScenarioMatchingWork: 40000,
  },
  maximumPolicySearchWorkPerCandidate: 10000,
  maximumPolicyRowsPerCandidate: 20,
  maximumIndependentPolicyWorkPerCandidate: 10000,
  independentInfeasibilityBudgetPerCandidate: { maximumFrontierStates: 100, maximumWork: 10000 },
  maximumAggregatePolicySearchWork: 20000,
  maximumAggregateIndependentPolicyWork: 40000,
};

test('actual live protected queue withholds clairvoyant lower candidate and revalidates complete source snapshot', () => {
  const scheduler = new QuantumScheduler({
    scheduling: { autoSchedule: false, maxConcurrentTasks: 1 },
  });
  try {
    const high = scheduler.submitTask(makeTask('H', 'quantum', 'critical')),
      low = scheduler.submitTask(makeTask('L', 'quantum', 'low'));
    const common = r.robust.common,
      id = (x: string) => (x === 'H' ? high.id : low.id);
    const q = {
      ...r,
      robust: {
        ...r.robust,
        common: {
          ...common,
          queue: {
            ...common.queue,
            protectedJobs: common.queue.protectedJobs.map((x) => ({ ...x, id: id(x.id) })),
            backfill: common.queue.backfill.map((x) => ({ ...x, id: id(x.id) })),
          },
          jobBellDemands: common.jobBellDemands.map((x) => ({ ...x, jobId: id(x.jobId) })),
          candidates: common.candidates.map((x) => ({ ...x, backfillIds: x.backfillIds.map(id) })),
        },
      },
    };
    const p = scheduler.inspectPendingRobustNonanticipativeProtectedBellMenu(q);
    assert.equal(p.replay.certificate?.selectedId, 'none');
    assert.equal(
      scheduler.revalidatePendingRobustNonanticipativeProtectedBellMenu(q, p).status,
      'revalidated-current-declared-robust-nonanticipative-protected-Bell-menu',
    );
    assert.equal(
      scheduler.revalidatePendingRobustNonanticipativeProtectedBellMenu(
        { ...q, robust: { ...q.robust, scenarios: [q.robust.scenarios[0]!] } },
        p,
      ).status,
      'robust-nonanticipative-protected-Bell-revalidation-withheld',
    );
    scheduler.submitTask(makeTask('new critical', 'quantum', 'critical'));
    assert.equal(
      scheduler.revalidatePendingRobustNonanticipativeProtectedBellMenu(q, p).status,
      'robust-nonanticipative-protected-Bell-revalidation-withheld',
    );
    assert.ok(scheduler.getTasks().every((t) => t.status === 'pending'));
    assert.deepEqual(scheduler.checkInvariants(), []);
  } finally {
    scheduler.shutdown();
  }
});
