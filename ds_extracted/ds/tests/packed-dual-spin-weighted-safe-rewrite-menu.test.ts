import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type PackedDualSpinRepeatedFaultArtifactRequest } from '../src/core/qpu/packed-dual-spin-repeated-fault-artifact.js';
import { type PackedDualSpinWeightedFaultProfileArtifactRequest } from '../src/core/qpu/packed-dual-spin-weighted-fault-profile-artifact.js';
import { selectPackedDualSpinWeightedSafeRewriteMenu } from '../src/core/qpu/packed-dual-spin-weighted-safe-rewrite-menu.js';
import { verifyPackedDualSpinWeightedSafeRewriteMenu } from '../src/core/qpu/packed-dual-spin-weighted-safe-rewrite-menu-replay.js';
const placement = {
  dataIds: ['a', 'b', 'c'],
  conveyorRails: [
    { id: 'r0', checkIds: ['x'] },
    { id: 'r1', checkIds: ['z'] },
  ],
  interactions: [
    { id: 'xa', dataId: 'a', checkId: 'x' },
    { id: 'xb', dataId: 'b', checkId: 'x' },
    { id: 'zc', dataId: 'c', checkId: 'z' },
  ],
  maximumWidth: 6,
  maximumPackedDotCount: 12,
  maximumPlacements: 100,
  maximumWork: 10000,
};
const read = (id: string) => ({
  placement,
  conveyorRailId: id,
  initialOffset: 0,
  eligibleReadoutOffsets: [0],
  sensorWindowPitch: 3,
  availableSensorWindows: [0],
  capacityPerWindowPerStop: 1,
  maximumStops: 2,
  maximumSequences: 100,
  maximumMatchingWork: 10000,
  maximumIndependentPlacementWork: 10000,
});
const r: PackedDualSpinRepeatedFaultArtifactRequest = {
  syndrome: {
    timing: {
      readouts: [read('r0'), read('r1')],
      checkOrders: [
        { checkId: 'x', basis: 'X', interactionIds: ['xa', 'xb'] },
        { checkId: 'z', basis: 'Z', interactionIds: ['zc'] },
      ],
      dataOrders: [
        { dataId: 'a', initialBasis: 'X', interactionIds: ['xa'] },
        { dataId: 'b', initialBasis: 'X', interactionIds: ['xb'] },
        { dataId: 'c', initialBasis: 'Z', interactionIds: ['zc'] },
      ],
      preparationTicks: 1,
      shuttleTicksPerSite: 1,
      gateTicks: 2,
      basisChangeTicks: 1,
      readoutBasisTicks: 1,
      measurementTicks: 2,
      resetTicks: 1,
      maximumCycleTicks: 100,
      maximumAncillaLifetimeTicks: 100,
      maximumSearchNodes: 10000,
      maximumSearchWork: 100000,
      maximumIndependentReadoutWork: 100000,
    },
    maximumIndependentTimingWork: 100000,
    maximumAbstractObservableWork: 10000,
    maximumIndependentAbstractWork: 100000,
  },
  repetitions: 2,
  maximumIndependentOrderWorkPerRound: 100000,
  maximumAggregateOrderWork: 220000,
  maximumFaultWeight: 1,
  maximumFaultCombinations: 10000,
  maximumFaultWork: 1000000,
  maximumIndependentFaultWork: 10000000,
  minimumRestrictedDetectorFaultWeight: 1,
};

test('actual faster rewrite with cheap undetected logical effect is excluded from finite safe timing menu', () => {
  const specification: PackedDualSpinWeightedFaultProfileArtifactRequest = {
    repeated: r,
    weightByKind: { prep: 2, gate: 2, idle: 2, measurement: 2 },
    profileLimits: {
      maximumTransitions: 1000000,
      maximumStates: 10000,
      maximumIndependentAssignments: 10000,
      maximumIndependentWork: 1000000,
      exclusiveProfileWeightThreshold: 2,
    },
    maximumColumnWork: 1000000,
  };
  const faster = {
      ...specification,
      repeated: {
        ...r,
        syndrome: { ...r.syndrome, timing: { ...r.syndrome.timing, gateTicks: 1 } },
      },
    },
    unsafe = { ...faster, weightByKind: { prep: 1, gate: 1, idle: 1, measurement: 1 } },
    req = {
      specification,
      candidates: [
        { id: 'unsafe-fast', model: unsafe },
        { id: 'safe-fast', model: faster },
      ],
      exclusiveWeightThreshold: 2,
      maximumDeclaredPackedDots: 100,
      maximumDeclaredRepeatedCycleTicks: 1000,
    };
  const p = selectPackedDualSpinWeightedSafeRewriteMenu(req);
  assert.ok(p.certificate);
  assert.equal(p.certificate.selectedId, 'safe-fast');
  assert.equal(p.certificate.rows[1]?.safeRefinement, false);
  assert.ok(
    p.certificate.rows[1].timing.totalRepeatedCycleTicks <
      p.certificate.rows[0]!.timing.totalRepeatedCycleTicks,
  );
  assert.equal(p.certificate.rows[2]?.eligible, true);
  assert.equal(
    verifyPackedDualSpinWeightedSafeRewriteMenu(req, p).status,
    'verified-declared-dual-spin-weighted-safe-rewrite-menu',
  );
  const forged = structuredClone(p);
  forged.certificate.rows[1]!.safeRefinement = true;
  assert.equal(verifyPackedDualSpinWeightedSafeRewriteMenu(req, forged).status, 'proof-mismatch');
});
