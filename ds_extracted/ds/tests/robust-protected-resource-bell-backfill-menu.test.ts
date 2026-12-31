import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectRobustProtectedResourceBellBackfillMenu,
  type RobustProtectedResourceBellBackfillMenuRequest,
} from '../src/core/qpu/robust-protected-resource-bell-backfill-menu.js';
import { verifyRobustProtectedResourceBellBackfillMenu } from '../src/core/qpu/robust-protected-resource-bell-backfill-menu-replay.js';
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
test('per-scenario locally best alternatives differ but only common lower subset remains robust', () => {
  const p = selectRobustProtectedResourceBellBackfillMenu(r);
  assert.ok(p.certificate);
  assert.deepEqual(
    p.certificate.proofs.map((s) => s.replay.certificate?.selectedId),
    ['A', 'B'],
  );
  assert.equal(p.certificate.selectedId, 'E');
  assert.deepEqual(
    p.certificate.rows.map((x) => x.admittedScenarioIds),
    [['first', 'second'], ['first'], ['second'], ['first', 'second']],
  );
  assert.equal(
    verifyRobustProtectedResourceBellBackfillMenu(r, p).status,
    'verified-robust-declared-protected-resource-Bell-menu-replay',
  );
  const bad = structuredClone(p);
  bad.certificate.selectedId = 'A';
  assert.equal(verifyRobustProtectedResourceBellBackfillMenu(r, bad).status, 'proof-mismatch');
  assert.equal(
    verifyRobustProtectedResourceBellBackfillMenu({ ...r, scenarios: [r.scenarios[0]!] }, p).status,
    'proof-mismatch',
  );
  assert.throws(
    () =>
      selectRobustProtectedResourceBellBackfillMenu({ ...r, maximumAllScenarioSourceWork: 31999 }),
    /aggregate caps/,
  );
});
