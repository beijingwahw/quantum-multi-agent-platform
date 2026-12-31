import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PackedDualSpinConveyorTimingRequest } from '../src/research/packed-dual-spin-conveyor-timing.js';
import { certifyPackedDualSpinCorrelatedPhaseLedger } from '../src/research/packed-dual-spin-correlated-phase-ledger.js';
import { verifyPackedDualSpinCorrelatedPhaseLedger } from '../src/research/packed-dual-spin-correlated-phase-ledger-replay.js';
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

const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
test('actual independently translated rail exposures retain opposite rail coordinates and exact spatial covariance', () => {
  const model = {
    timing: {
      ...r,
      readouts: [r.readouts[0], { ...r.readouts[1], eligibleReadoutOffsets: [0] }] as const,
    },
    maximumIndependentTimingWork: 100000,
    rhoPosition: f(1),
    rhoRail: f(1, 2),
    rhoTime: f(1),
    stationarySampleVariance: f(1, 100),
    contrast: ['a', 'b', 'x', 'z'].map((qubitId) => ({ qubitId, weight: 1 })),
    echoToggles: [],
    maximumSampleTicks: 100,
    maximumExposures: 1000,
    maxRationalBits: 1024,
    maximumCovarianceWork: 1000000,
  };
  const p = certifyPackedDualSpinCorrelatedPhaseLedger(model);
  assert.ok(p.certificate);
  assert.ok(p.certificate.exposures.some((e) => e.qubitId === 'x' && e.rail === -1));
  assert.ok(p.certificate.exposures.some((e) => e.qubitId === 'z' && e.rail === 1));
  assert.equal(
    verifyPackedDualSpinCorrelatedPhaseLedger(model, p, 1000000).status,
    'verified-packed-dual-spin-correlated-idle-phase-ledger',
  );
  const bad = structuredClone(p);
  bad.certificate.exposures.find((e) => e.qubitId === 'z')!.rail = 0;
  assert.equal(
    verifyPackedDualSpinCorrelatedPhaseLedger(model, bad, 1000000).status,
    'proof-mismatch',
  );
});
