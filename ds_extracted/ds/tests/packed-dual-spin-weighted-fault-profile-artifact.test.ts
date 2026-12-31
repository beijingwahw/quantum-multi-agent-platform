import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type PackedDualSpinRepeatedFaultArtifactRequest } from '../src/core/qpu/packed-dual-spin-repeated-fault-artifact.js';
import {
  compilePackedDualSpinWeightedFaultProfileArtifact,
  type PackedDualSpinWeightedFaultProfileArtifactRequest,
} from '../src/core/qpu/packed-dual-spin-weighted-fault-profile-artifact.js';
import { verifyPackedDualSpinWeightedFaultProfileArtifact } from '../src/core/qpu/packed-dual-spin-weighted-fault-profile-artifact-replay.js';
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
test('actual timed original dual-spin source binds weighted detector and logical-effect columns', () => {
  const req: PackedDualSpinWeightedFaultProfileArtifactRequest = {
    repeated: r,
    weightByKind: { prep: 1, gate: 1, idle: 1, measurement: 1 },
    profileLimits: {
      maximumTransitions: 1000000,
      maximumStates: 10000,
      maximumIndependentAssignments: 10000,
      maximumIndependentWork: 1000000,
      exclusiveProfileWeightThreshold: 2,
    },
    maximumColumnWork: 1000000,
  };
  const p = compilePackedDualSpinWeightedFaultProfileArtifact(req);
  assert.ok(p.certificate);
  assert.equal(p.certificate.profileRequest.detectorBitCount, 6);
  assert.equal(p.certificate.profileRequest.effectBitCount, 6);
  assert.ok(p.certificate.profileRequest.groups.length > 10);
  assert.ok(
    p.certificate.profileReplay.certificate.rows.some(
      (x) => x.minimumWeight === '1' && x.effect !== '000000',
    ),
  );
  const v = verifyPackedDualSpinWeightedFaultProfileArtifact(req, p);
  assert.equal(v.status, 'verified-declared-dual-spin-weighted-fault-profile-artifact');
  const forged = structuredClone(p);
  Object.defineProperty(forged.certificate.profileRequest.groups[0]!.events[0]!, 'effect', {
    value: '111111',
  });
  assert.equal(
    verifyPackedDualSpinWeightedFaultProfileArtifact(req, forged).status,
    'proof-mismatch',
  );
  assert.equal(
    verifyPackedDualSpinWeightedFaultProfileArtifact(
      { ...req, weightByKind: { ...req.weightByKind, idle: 2 } },
      p,
    ).status,
    'proof-mismatch',
  );
  assert.equal(
    compilePackedDualSpinWeightedFaultProfileArtifact({ ...req, maximumColumnWork: 1 }).certificate,
    null,
  );
});
