import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectProtectedResourceBellBackfillMenu,
  type ProtectedResourceBellBackfillMenuRequest,
} from '../src/core/qpu/protected-resource-bell-backfill-menu.js';
import { verifyProtectedResourceBellBackfillMenu } from '../src/core/qpu/protected-resource-bell-backfill-menu-replay.js';
const demand = (units: number) => [{ resourceId: 'slots', units }];
test('joint protected backfill menu excludes resource-feasible low job that would steal higher-priority one-use Bell pair', () => {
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
  const e = selectProtectedResourceBellBackfillMenu(r);
  assert.equal(e.certificate?.selectedId, 'good');
  assert.deepEqual(
    e.certificate?.rows.map((x) => x.rejection),
    [null, 'Bell-pair-inadmissible', null, 'resource-inadmissible'],
  );
  assert.equal(verifyProtectedResourceBellBackfillMenu(r, e).certificate?.selectedId, 'good');
  assert.ok(e.certificate);
  assert.equal(
    verifyProtectedResourceBellBackfillMenu(r, {
      ...e,
      certificate: { ...e.certificate, selectedId: 'bad-pair' },
    }).status,
    'proof-mismatch',
  );
});
