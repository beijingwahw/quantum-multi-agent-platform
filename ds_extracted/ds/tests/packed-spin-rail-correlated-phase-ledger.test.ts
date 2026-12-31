import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PackedSpinRailTimingRequest } from '../src/research/packed-spin-rail-timing.js';
import { certifyPackedSpinRailCorrelatedPhaseLedger } from '../src/research/packed-spin-rail-correlated-phase-ledger.js';
import { verifyPackedSpinRailCorrelatedPhaseLedger } from '../src/research/packed-spin-rail-correlated-phase-ledger-replay.js';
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
test('exact itinerary-derived correlated idle phase covariance differs from independent marginals and verifies PSD', () => {
  const p = certifyPackedSpinRailCorrelatedPhaseLedger(model);
  assert.ok(p.certificate);
  const v = p.certificate.contrastVariance,
    u = p.certificate.independentSameMarginalVariance;
  assert.ok(
    BigInt(v.numerator) * BigInt(u.denominator) > BigInt(u.numerator) * BigInt(v.denominator),
  );
  assert.equal(
    verifyPackedSpinRailCorrelatedPhaseLedger(model, p, 1000000).status,
    'verified-packed-spin-rail-correlated-idle-phase-ledger',
  );
  const bad = structuredClone(p);
  bad.certificate.covariance[0]![0]!.numerator = '0';
  assert.equal(
    verifyPackedSpinRailCorrelatedPhaseLedger(model, bad, 1000000).status,
    'proof-mismatch',
  );
  const q = { ...model, rhoPosition: f(0), rhoRail: f(0), rhoTime: f(0) },
    white = certifyPackedSpinRailCorrelatedPhaseLedger(q);
  assert.deepEqual(
    white.certificate?.contrastVariance,
    white.certificate?.independentSameMarginalVariance,
  );
  assert.equal(
    verifyPackedSpinRailCorrelatedPhaseLedger(q, white, 1000000).status,
    'verified-packed-spin-rail-correlated-idle-phase-ledger',
  );
});
test('declared echo signs and covariance work caps remain tied to actual idle samples', () => {
  const q = { ...model, echoToggles: [{ qubitId: 'd0', tick: 0 }] },
    p = certifyPackedSpinRailCorrelatedPhaseLedger(q);
  assert.equal(p.certificate?.exposures.find((x) => x.qubitId === 'd0')?.sign, -1);
  assert.equal(
    verifyPackedSpinRailCorrelatedPhaseLedger(q, p, 1000000).status,
    'verified-packed-spin-rail-correlated-idle-phase-ledger',
  );
  assert.equal(
    certifyPackedSpinRailCorrelatedPhaseLedger({ ...model, maximumSampleTicks: 1 }).status,
    'rail-phase-sample-horizon-withheld',
  );
  assert.throws(
    () =>
      certifyPackedSpinRailCorrelatedPhaseLedger({
        ...model,
        echoToggles: [{ qubitId: 'd0', tick: 1 }],
      }),
    /non-idle/,
  );
});
