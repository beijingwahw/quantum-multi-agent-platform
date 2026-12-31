import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PackedSpinRailTimingRequest } from '../src/research/packed-spin-rail-timing.js';
import { auditPackedSpinRailSyndromeObservables } from '../src/research/packed-spin-rail-syndrome-observables.js';
import { verifyPackedSpinRailSyndromeObservables } from '../src/research/packed-spin-rail-syndrome-observables-replay.js';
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

test('commuting CSS checks with consistent crossing order have correct syndrome observables', () => {
  const request = { timing: r, maximumIndependentTimingWork: 100000, maximumObservableWork: 10000 };
  const p = auditPackedSpinRailSyndromeObservables(request);
  assert.ok(p.certificate);
  assert.equal(p.certificate.cssChecksCommute, true);
  assert.equal(p.certificate.allIdealMeasurementObservablesMatch, true);
  assert.equal(
    verifyPackedSpinRailSyndromeObservables(request, p, 100000).status,
    'verified-packed-spin-rail-syndrome-observables',
  );
  const bad = structuredClone(p);
  bad.certificate.rows[0]!.propagatedX = '0000';
  assert.equal(
    verifyPackedSpinRailSyndromeObservables(request, bad, 100000).status,
    'proof-mismatch',
  );
});
test('CSS commute alone does not establish correctness of an actual interleaved CNOT order', () => {
  const timing: PackedSpinRailTimingRequest = {
    ...r,
    checkOrders: [r.checkOrders[0]!, { checkId: 'y', basis: 'Z', interactionIds: ['yd1', 'yd0'] }],
    dataOrders: [
      r.dataOrders[0]!,
      { dataId: 'd1', initialBasis: 'Z', interactionIds: ['yd1', 'xd1'] },
    ],
  };
  const request = { timing, maximumIndependentTimingWork: 100000, maximumObservableWork: 10000 };
  const p = auditPackedSpinRailSyndromeObservables(request);
  assert.equal(p.certificate?.cssChecksCommute, true);
  assert.equal(p.certificate?.allIdealMeasurementObservablesMatch, false);
  assert.ok(p.certificate?.rows.some((x) => x.incompatibleAncillas.length > 0));
  assert.equal(
    verifyPackedSpinRailSyndromeObservables(request, p, 100000).status,
    'verified-packed-spin-rail-syndrome-observables',
  );
});
