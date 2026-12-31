import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compileStagedBellProtectedPairPlanningArtifact,
  type StagedBellProtectedPairPlanningArtifactRequest,
} from '../src/core/qpu/staged-bell-protected-pair-planning-artifact.js';
import { verifyStagedBellProtectedPairPlanningArtifact } from '../src/core/qpu/staged-bell-protected-pair-planning-artifact-replay.js';
test('original staged pair windows bind to globally channel-qualified one-use identity without claiming alternative histories', () => {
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
  const r: StagedBellProtectedPairPlanningArtifactRequest = {
    sources: [source('C'), source('D')],
    matching: {
      protectedDemands: [{ id: 'H', channelId: 'C', consumeTick: 4 }],
      backfill: [
        { id: 'L1', demands: [{ id: 'low-c', channelId: 'C', consumeTick: 3 }] },
        { id: 'L2', demands: [{ id: 'low-d', channelId: 'D', consumeTick: 3 }] },
      ],
      maximumEdgeChecks: 1000,
      maximumMatchingWork: 10000,
    },
    maximumAggregateSourceWork: 2000,
  };
  const e = compileStagedBellProtectedPairPlanningArtifact(r);
  assert.deepEqual(e.certificate?.protectedAssignments, [
    { demandId: 'H', pairId: JSON.stringify(['C', 'pair']) },
  ]);
  assert.deepEqual(e.certificate?.acceptedBackfillIds, ['L2']);
  assert.equal(e.certificate?.alternativeConsumeHistoriesEstablished, false);
  assert.equal(
    verifyStagedBellProtectedPairPlanningArtifact(r, e).status,
    'verified-staged-protected-pair-planning',
  );
  assert.ok(e.certificate);
  const forged = structuredClone(e);
  forged.certificate.pairBindings[0]!.sourcePairId = 'fake';
  assert.equal(verifyStagedBellProtectedPairPlanningArtifact(r, forged).status, 'proof-mismatch');
});
