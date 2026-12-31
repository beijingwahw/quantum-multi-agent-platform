import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectRobustNonanticipativeProtectedBellMenu,
  type RobustNonanticipativeProtectedBellMenuRequest,
} from '../src/core/qpu/robust-nonanticipative-protected-bell-menu.js';
import { verifyRobustNonanticipativeProtectedBellMenu } from '../src/core/qpu/robust-nonanticipative-protected-bell-menu-replay.js';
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
test('robust scenario-wise lower match is clairvoyant; independent negative policy keeps protected demand safe', () => {
  const p = selectRobustNonanticipativeProtectedBellMenu(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.robustReplay.certificate?.selectedId, 'low');
  assert.equal(p.certificate.selectedId, 'none');
  assert.equal(p.certificate.rows[1]!.rejection, 'verified-no-declared-nonanticipative-policy');
  assert.equal(
    verifyRobustNonanticipativeProtectedBellMenu(r, p).status,
    'verified-declared-robust-nonanticipative-protected-Bell-menu-replay',
  );
  const bad = structuredClone(p);
  bad.certificate.selectedId = 'low';
  assert.equal(verifyRobustNonanticipativeProtectedBellMenu(r, bad).status, 'proof-mismatch');
  const q = {
    ...r,
    robust: {
      ...r.robust,
      scenarios: [
        { id: 'one', sources: [source(8, 1, true)] },
        { id: 'two', sources: [source(1, 8, true)] },
      ],
    },
  };
  const positive = selectRobustNonanticipativeProtectedBellMenu(q);
  assert.equal(positive.certificate?.selectedId, 'low');
  assert.equal(
    verifyRobustNonanticipativeProtectedBellMenu(q, positive).status,
    'verified-declared-robust-nonanticipative-protected-Bell-menu-replay',
  );
  assert.equal(
    selectRobustNonanticipativeProtectedBellMenu({
      ...r,
      independentInfeasibilityBudgetPerCandidate: { maximumFrontierStates: 1, maximumWork: 10000 },
    }).status,
    'robust-nonanticipative-negative-proof-withheld',
  );
});
