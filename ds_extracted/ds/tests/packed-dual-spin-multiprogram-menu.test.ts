import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PackedDualSpinRepeatedFaultArtifactRequest } from '../src/core/qpu/packed-dual-spin-repeated-fault-artifact.js';
import type { PackedDualSpinRepeatedFaultMenuRequest } from '../src/core/qpu/packed-dual-spin-repeated-fault-menu.js';
import {
  selectPackedDualSpinMultiprogramMenu,
  type PackedDualSpinMultiprogramMenuRequest,
} from '../src/core/qpu/packed-dual-spin-multiprogram-menu.js';
import { verifyPackedDualSpinMultiprogramMenu } from '../src/core/qpu/packed-dual-spin-multiprogram-menu-replay.js';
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

const menu: PackedDualSpinRepeatedFaultMenuRequest = {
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
  candidates: [{ id: 'fast', plan: r }],
  maximumAggregateDeclaredWork: 100000000,
};
test('multiple-choice resource menu protects original admission order under single slot and verifies two-job expansion', () => {
  const request: PackedDualSpinMultiprogramMenuRequest = {
    tasks: [
      { id: 'first', menu },
      { id: 'second', menu },
    ],
    maximumTotalPackedDots: 30,
    maximumConcurrentJobs: 1,
    maximumAggregateMenuWork: 200000000,
    maximumStates: 100,
    maximumTransitions: 1000,
  };
  const p = selectPackedDualSpinMultiprogramMenu(request);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.ledger.admissionVector, [true, false]);
  assert.equal(p.certificate.ledger.selected[0]!.taskId, 'first');
  assert.equal(
    verifyPackedDualSpinMultiprogramMenu(request, p, 1000).status,
    'verified-declared-dual-spin-multiprogram-menu-replay',
  );
  const q = { ...request, maximumConcurrentJobs: 2 },
    expanded = selectPackedDualSpinMultiprogramMenu(q);
  assert.equal(expanded.certificate?.ledger.concurrentJobs, 2);
  assert.equal(
    verifyPackedDualSpinMultiprogramMenu(q, expanded, 1000).status,
    'verified-declared-dual-spin-multiprogram-menu-replay',
  );
  const bad = structuredClone(p);
  bad.certificate.ledger.totalPackedDots++;
  assert.equal(verifyPackedDualSpinMultiprogramMenu(request, bad, 1000).status, 'proof-mismatch');
});
