import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizePackedDualSpinConveyorTiming,
  type PackedDualSpinConveyorTimingRequest,
} from '../src/research/packed-dual-spin-conveyor-timing.js';
import { verifyPackedDualSpinConveyorTiming } from '../src/research/packed-dual-spin-conveyor-timing-replay.js';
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
test('two independently translated rails share synchronized CNOT and readout stop, exact eight-tick cycle optimum', () => {
  const p = optimizePackedDualSpinConveyorTiming(r);
  assert.ok(p.certificate);
  assert.deepEqual(
    p.certificate.timing.gateStops.map((s) => s.interactionIds),
    [['xa', 'zb']],
  );
  assert.deepEqual(
    p.certificate.timing.readoutStops.map((s) => s.readoutRailIds),
    [['r0', 'r1']],
  );
  assert.equal(p.certificate.timing.cycleTicks, 8);
  assert.equal(p.certificate.timing.maximumLifetimeTicks, 3);
  assert.equal(
    verifyPackedDualSpinConveyorTiming(r, p, 100000).status,
    'verified-optimal-fixed-packed-dual-spin-conveyor-timing',
  );
  const bad = structuredClone(p);
  assert.ok(bad.certificate);
  bad.certificate.timing.gateStops[0]!.offsets[1] = 0;
  assert.equal(verifyPackedDualSpinConveyorTiming(r, bad, 100000).status, 'proof-mismatch');
  assert.equal(
    optimizePackedDualSpinConveyorTiming({ ...r, maximumCycleTicks: 7 }).status,
    'no-declared-fixed-dual-spin-conveyor-timing',
  );
  assert.equal(
    verifyPackedDualSpinConveyorTiming(r, p, 1).status,
    'independent-packed-dual-timing-work-withheld',
  );
});
