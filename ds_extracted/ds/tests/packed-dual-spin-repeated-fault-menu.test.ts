import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PackedDualSpinRepeatedFaultArtifactRequest } from '../src/core/qpu/packed-dual-spin-repeated-fault-artifact.js';
import {
  selectPackedDualSpinRepeatedFaultMenu,
  type PackedDualSpinRepeatedFaultMenuRequest,
} from '../src/core/qpu/packed-dual-spin-repeated-fault-menu.js';
import { verifyPackedDualSpinRepeatedFaultMenu } from '../src/core/qpu/packed-dual-spin-repeated-fault-menu-replay.js';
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

test('verified same CSS support menu ranks exact resource-and-restricted-fault qualified alternatives only', () => {
  const slow = {
      ...r,
      syndrome: { ...r.syndrome, timing: { ...r.syndrome.timing, gateTicks: 3 } },
    },
    withheld = {
      ...r,
      syndrome: { ...r.syndrome, timing: { ...r.syndrome.timing, maximumCycleTicks: 1 } },
    };
  const request: PackedDualSpinRepeatedFaultMenuRequest = {
    common: {
      dataIds: placement.dataIds,
      checks: [
        { id: 'x', basis: 'X', dataIds: ['a', 'b'] },
        { id: 'z', basis: 'Z', dataIds: ['c'] },
      ],
      repetitions: 2,
      minimumRestrictedDetectorFaultWeight: 1,
      maximumPackedDotCount: 12,
      maximumCycleTicks: 100,
      maximumAncillaLifetimeTicks: 100,
    },
    candidates: [
      { id: 'slow', plan: slow },
      { id: 'fast', plan: r },
      { id: 'unknown', plan: withheld },
    ],
    maximumAggregateDeclaredWork: 100000000,
  };
  const p = selectPackedDualSpinRepeatedFaultMenu(request);
  assert.ok(p.certificate);
  assert.equal(p.certificate.selectedId, 'fast');
  assert.equal(p.certificate.rows[2]!.classification, 'restricted-fault-or-order-proof-withheld');
  assert.equal(
    verifyPackedDualSpinRepeatedFaultMenu(request, p).status,
    'verified-packed-dual-spin-repeated-fault-menu-replay',
  );
  const bad = structuredClone(p);
  bad.certificate.selectedId = 'unknown';
  assert.equal(verifyPackedDualSpinRepeatedFaultMenu(request, bad).status, 'proof-mismatch');
});
