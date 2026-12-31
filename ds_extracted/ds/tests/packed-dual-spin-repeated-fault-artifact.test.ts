import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compilePackedDualSpinRepeatedFaultArtifact,
  type PackedDualSpinRepeatedFaultArtifactRequest,
} from '../src/core/qpu/packed-dual-spin-repeated-fault-artifact.js';
import { verifyPackedDualSpinRepeatedFaultArtifact } from '../src/core/qpu/packed-dual-spin-repeated-fault-artifact-replay.js';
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
test('actual dual rail repeated fault artifact derives original idle boundary intervals and restricted threshold', () => {
  const p = compilePackedDualSpinRepeatedFaultArtifact(r);
  assert.ok(p.certificate);
  assert.equal(
    p.certificate.repeatedResources.totalRepeatedCycleTicks,
    p.certificate.repeatedResources.cycleTicks * 2,
  );
  assert.ok(p.certificate.idleIntervals.length > 0);
  assert.equal(p.certificate.restrictedDetectorFaultWeightLowerBound, 1);
  assert.equal(p.certificate.fullPhysicalCircuitDistanceEstablished, false);
  assert.equal(
    verifyPackedDualSpinRepeatedFaultArtifact(r, p).status,
    'verified-packed-dual-conveyor-repeated-fault-artifact',
  );
  const bad = structuredClone(p);
  bad.certificate.idleIntervals[0]!.endTick++;
  assert.equal(verifyPackedDualSpinRepeatedFaultArtifact(r, bad).status, 'proof-mismatch');
  assert.equal(
    compilePackedDualSpinRepeatedFaultArtifact({ ...r, minimumRestrictedDetectorFaultWeight: 2 })
      .status,
    'dual-repeated-restricted-detector-threshold-not-met',
  );
});
