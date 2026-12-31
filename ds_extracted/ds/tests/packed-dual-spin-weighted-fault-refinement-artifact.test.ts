import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type PackedDualSpinRepeatedFaultArtifactRequest } from '../src/core/qpu/packed-dual-spin-repeated-fault-artifact.js';
import { type PackedDualSpinWeightedFaultProfileArtifactRequest } from '../src/core/qpu/packed-dual-spin-weighted-fault-profile-artifact.js';
import { compilePackedDualSpinWeightedFaultRefinementArtifact } from '../src/core/qpu/packed-dual-spin-weighted-fault-refinement-artifact.js';
import { verifyPackedDualSpinWeightedFaultRefinementArtifact } from '../src/core/qpu/packed-dual-spin-weighted-fault-refinement-artifact-replay.js';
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
test('actual same timed CSS circuit admits finite weighted refinement only in safe direction', () => {
  const candidate: PackedDualSpinWeightedFaultProfileArtifactRequest = {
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
    },
    specification = { ...candidate, weightByKind: { prep: 2, gate: 2, idle: 2, measurement: 2 } },
    req = { candidate, specification, exclusiveWeightThreshold: 2 };
  const p = compilePackedDualSpinWeightedFaultRefinementArtifact(req);
  assert.ok(p.certificate);
  assert.equal(p.certificate.candidateFaultBoundedBySpecification.holds, false);
  assert.equal(p.certificate.specificationFaultBoundedByCandidate.holds, true);
  assert.equal(
    p.certificate.candidateFaultBoundedBySpecification.firstViolation?.sourceMinimumWeight,
    '1',
  );
  assert.equal(
    p.certificate.candidateFaultBoundedBySpecification.firstViolation?.targetMinimumWeight,
    null,
  );
  assert.equal(
    verifyPackedDualSpinWeightedFaultRefinementArtifact(req, p).status,
    'verified-declared-dual-spin-weighted-fault-refinement-artifact',
  );
  const q = compilePackedDualSpinWeightedFaultRefinementArtifact({
    ...req,
    exclusiveWeightThreshold: 1,
  });
  assert.equal(q.certificate?.faultEquivalentOnDeclaredModel, true);
  assert.equal(
    compilePackedDualSpinWeightedFaultRefinementArtifact({ ...req, exclusiveWeightThreshold: 3 })
      .certificate,
    null,
  );
  assert.equal(
    verifyPackedDualSpinWeightedFaultRefinementArtifact({ ...req, specification: candidate }, p)
      .status,
    'proof-mismatch',
  );
});
