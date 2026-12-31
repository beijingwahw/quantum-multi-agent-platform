import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizePackedSpinRailTiming,
  type PackedSpinRailTimingRequest,
} from '../src/research/packed-spin-rail-timing.js';
import { verifyPackedSpinRailTiming } from '../src/research/packed-spin-rail-timing-replay.js';
const r: PackedSpinRailTimingRequest = {
  readout: {
    placement: {
      dataIds: ['d0', 'd1'],
      conveyorRails: [{ id: 'r', checkIds: ['x', 'y'] }],
      interactions: ['x', 'y'].flatMap((checkId) =>
        ['d0', 'd1'].map((dataId) => ({ id: checkId + dataId, checkId, dataId })),
      ),
      maximumWidth: 4,
      maximumPackedDotCount: 6,
      maximumPlacements: 100,
      maximumWork: 10000,
    },
    conveyorRailId: 'r',
    initialOffset: 0,
    eligibleReadoutOffsets: [0, 1, -1],
    sensorWindowPitch: 3,
    availableSensorWindows: [0],
    capacityPerWindowPerStop: 1,
    maximumStops: 3,
    maximumSequences: 100,
    maximumMatchingWork: 10000,
    maximumIndependentPlacementWork: 10000,
  },
  checkOrders: [
    { checkId: 'x', basis: 'X', interactionIds: ['xd0', 'xd1'] },
    { checkId: 'y', basis: 'Z', interactionIds: ['yd0', 'yd1'] },
  ],
  dataOrders: [
    { dataId: 'd0', initialBasis: 'X', interactionIds: ['xd0', 'yd0'] },
    { dataId: 'd1', initialBasis: 'X', interactionIds: ['xd1', 'yd1'] },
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
};
test('fixed packed order timing independently verifies full stop-sequence optimum and exact lifetime ledger', () => {
  const p = optimizePackedSpinRailTiming(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.timing.cycleTicks, 22);
  assert.equal(p.certificate.timing.maximumLifetimeTicks, 18);
  assert.equal(
    verifyPackedSpinRailTiming(r, p, 100000).status,
    'verified-optimal-fixed-packed-spin-rail-timing',
  );
  const bad = structuredClone(p);
  assert.ok(bad.certificate);
  bad.certificate.timing.gateStops[0]!.gateStartTick++;
  assert.equal(verifyPackedSpinRailTiming(r, bad, 100000).status, 'proof-mismatch');
  assert.equal(
    optimizePackedSpinRailTiming({ ...r, maximumCycleTicks: 21 }).status,
    'no-declared-fixed-packed-spin-timing',
  );
  assert.equal(
    optimizePackedSpinRailTiming({ ...r, maximumSearchNodes: 1 }).status,
    'packed-spin-rail-timing-search-withheld',
  );
  assert.equal(
    verifyPackedSpinRailTiming(r, p, 1).status,
    'independent-packed-spin-timing-work-withheld',
  );
});
test('ready disjoint same-displacement gates may be coalesced or delayed, exact optimum independently enumerated', () => {
  const q: PackedSpinRailTimingRequest = {
    ...r,
    checkOrders: [r.checkOrders[0]!, { checkId: 'y', basis: 'Z', interactionIds: ['yd1', 'yd0'] }],
    dataOrders: [
      r.dataOrders[0]!,
      { dataId: 'd1', initialBasis: 'Z', interactionIds: ['yd1', 'xd1'] },
    ],
  };
  const p = optimizePackedSpinRailTiming(q);
  assert.ok(p.certificate);
  assert.ok(p.certificate.completeSchedules > 2);
  assert.equal(
    verifyPackedSpinRailTiming(q, p, 100000).status,
    'verified-optimal-fixed-packed-spin-rail-timing',
  );
});
