import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PackedSpinRailTimingRequest } from '../src/research/packed-spin-rail-timing.js';
import { optimizePackedSpinRailCorrelatedEchoes } from '../src/research/packed-spin-rail-correlated-echo-optimization.js';
import { verifyPackedSpinRailCorrelatedEchoes } from '../src/research/packed-spin-rail-correlated-echo-optimization-replay.js';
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

const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
const model = {
  timing: r,
  maximumIndependentTimingWork: 100000,
  rhoPosition: f(1),
  rhoRail: f(1),
  rhoTime: f(1),
  stationarySampleVariance: f(1, 100),
  contrast: ['d0', 'd1', 'x', 'y'].map((qubitId) => ({ qubitId, weight: 1 })),
  echoToggles: [],
  maximumSampleTicks: 100,
  maximumExposures: 1000,
  maxRationalBits: 1024,
  maximumCovarianceWork: 1000000,
};

test('actual rail idle correlated full phase echo sign optimum independently matches direct complete mask enumeration', () => {
  const base = model;
  const r = {
    base,
    eligibleToggles: [
      { qubitId: 'd0', tick: 0 },
      { qubitId: 'd1', tick: 0 },
    ],
    maximumTotalEchoes: 1,
    maximumEchoesPerQubit: 1,
    maximumSelections: 100,
    maximumSearchWork: 1000000,
    maximumIndependentLedgerWork: 1000000,
  };
  const p = optimizePackedSpinRailCorrelatedEchoes(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.selectedIndices.length, 1);
  assert.equal(p.certificate.examinedSelections, 3);
  const zero = p.certificate.baseReplay.certificate.contrastVariance,
    v = p.certificate.minimumContrastVariance;
  assert.ok(
    BigInt(v.numerator) * BigInt(zero.denominator) < BigInt(zero.numerator) * BigInt(v.denominator),
  );
  assert.equal(
    verifyPackedSpinRailCorrelatedEchoes(r, p, 1000000).status,
    'verified-optimal-declared-rail-correlated-echo-signs',
  );
  const bad = structuredClone(p);
  bad.certificate.selectedIndices = [];
  assert.equal(verifyPackedSpinRailCorrelatedEchoes(r, bad, 1000000).status, 'proof-mismatch');
  assert.equal(
    verifyPackedSpinRailCorrelatedEchoes(r, p, 1).status,
    'independent-rail-echo-work-withheld',
  );
});
