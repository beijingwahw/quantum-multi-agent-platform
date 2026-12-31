import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PackedDualSpinConveyorTimingRequest } from '../src/research/packed-dual-spin-conveyor-timing.js';
import { compilePackedDualSpinConveyorSyndromeArtifact } from '../src/core/qpu/packed-dual-spin-conveyor-syndrome-artifact.js';
import { verifyPackedDualSpinConveyorSyndromeArtifact } from '../src/core/qpu/packed-dual-spin-conveyor-syndrome-artifact-replay.js';
const placement = {
  dataIds: ['a', 'b'],
  conveyorRails: [
    { id: 'r0', checkIds: ['x'] },
    { id: 'r1', checkIds: ['z'] },
  ],
  interactions: [
    { id: 'xa', dataId: 'a', checkId: 'x' },
    { id: 'zb', dataId: 'b', checkId: 'z' },
  ],
  maximumWidth: 4,
  maximumPackedDotCount: 8,
  maximumPlacements: 100,
  maximumWork: 10000,
};
const readout = (id: string, offset: number) => ({
  placement,
  conveyorRailId: id,
  initialOffset: 0,
  eligibleReadoutOffsets: [offset],
  sensorWindowPitch: 3,
  availableSensorWindows: [0],
  capacityPerWindowPerStop: 1,
  maximumStops: 2,
  maximumSequences: 100,
  maximumMatchingWork: 10000,
  maximumIndependentPlacementWork: 10000,
});
const r: PackedDualSpinConveyorTimingRequest = {
  readouts: [readout('r0', 0), readout('r1', 1)],
  checkOrders: [
    { checkId: 'x', basis: 'X', interactionIds: ['xa'] },
    { checkId: 'z', basis: 'Z', interactionIds: ['zb'] },
  ],
  dataOrders: [
    { dataId: 'a', initialBasis: 'X', interactionIds: ['xa'] },
    { dataId: 'b', initialBasis: 'Z', interactionIds: ['zb'] },
  ],
  preparationTicks: 0,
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
};

test('compile verified dual-conveyor timing only when actual gate order implements ideal canonical CSS permutation', () => {
  const request = {
    timing: r,
    maximumIndependentTimingWork: 100000,
    maximumAbstractObservableWork: 10000,
    maximumIndependentAbstractWork: 100000,
  };
  const p = compilePackedDualSpinConveyorSyndromeArtifact(request);
  assert.ok(p.certificate);
  assert.equal(p.certificate.resources.cycleTicks, 8);
  assert.equal(p.certificate.idealAbstractCnotPermutationEquivalent, true);
  assert.equal(
    verifyPackedDualSpinConveyorSyndromeArtifact(request, p).status,
    'verified-packed-dual-conveyor-syndrome-artifact',
  );
  const bad = structuredClone(p);
  bad.certificate.resources.cycleTicks++;
  assert.equal(verifyPackedDualSpinConveyorSyndromeArtifact(request, bad).status, 'proof-mismatch');
  const invalidPlacement = {
    ...placement,
    interactions: [
      { id: 'xa', dataId: 'a', checkId: 'x' },
      { id: 'xb', dataId: 'b', checkId: 'x' },
      { id: 'za', dataId: 'a', checkId: 'z' },
      { id: 'zb', dataId: 'b', checkId: 'z' },
    ],
  };
  const invalid: PackedDualSpinConveyorTimingRequest = {
    ...r,
    readouts: [
      { ...r.readouts[0], placement: invalidPlacement, eligibleReadoutOffsets: [0] },
      { ...r.readouts[1], placement: invalidPlacement, eligibleReadoutOffsets: [0] },
    ],
    checkOrders: [
      { checkId: 'x', basis: 'X', interactionIds: ['xa', 'xb'] },
      { checkId: 'z', basis: 'Z', interactionIds: ['zb', 'za'] },
    ],
    dataOrders: [
      { dataId: 'a', initialBasis: 'X', interactionIds: ['xa', 'za'] },
      { dataId: 'b', initialBasis: 'Z', interactionIds: ['zb', 'xb'] },
    ],
  };
  assert.equal(
    compilePackedDualSpinConveyorSyndromeArtifact({ ...request, timing: invalid }).status,
    'dual-conveyor-abstract-syndrome-equivalence-withheld',
  );
});
