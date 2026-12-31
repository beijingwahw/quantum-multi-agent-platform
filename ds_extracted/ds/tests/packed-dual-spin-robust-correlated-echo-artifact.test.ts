import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PackedDualSpinConveyorTimingRequest } from '../src/research/packed-dual-spin-conveyor-timing.js';
import { compilePackedDualSpinRobustCorrelatedEchoArtifact } from '../src/core/qpu/packed-dual-spin-robust-correlated-echo-artifact.js';
import { verifyPackedDualSpinRobustCorrelatedEchoArtifact } from '../src/core/qpu/packed-dual-spin-robust-correlated-echo-artifact-replay.js';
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
test('same actual two-rail itinerary binds independently verified robust common echo sign pattern across distinct scenarios', () => {
  const request = {
    base: {
      timing: r,
      maximumIndependentTimingWork: 100000,
      contrast: ['a', 'b', 'x', 'z'].map((qubitId) => ({ qubitId, weight: 1 })),
      maximumSampleTicks: 100,
      maximumExposures: 1000,
      maxRationalBits: 1024,
      maximumCovarianceWork: 1000000,
    },
    robust: {
      scenarios: [
        {
          id: 'white',
          rhoPosition: f(0),
          rhoRail: f(0),
          rhoTime: f(0),
          stationarySampleVariance: f(1, 100),
        },
        {
          id: 'correlated',
          rhoPosition: f(1),
          rhoRail: f(1),
          rhoTime: f(1),
          stationarySampleVariance: f(1, 100),
        },
      ],
      eligibleToggles: [
        { qubitId: 'a', tick: 0 },
        { qubitId: 'b', tick: 0 },
      ],
      maximumTotalEchoes: 1,
      maximumEchoesPerQubit: 1,
      maximumSelections: 10,
      maximumWork: 1000000,
    },
    maximumIndependentLedgerWork: 1000000,
    maximumIndependentEchoWork: 1000000,
    maximumAggregateDeclaredLedgerWork: 8400000,
    maximumWorstContrastVariance: f(100),
  };
  const p = compilePackedDualSpinRobustCorrelatedEchoArtifact(request);
  assert.ok(p.certificate);
  assert.equal(p.certificate.baseProofs.length, 2);
  assert.equal(p.certificate.finalProofs.length, 2);
  assert.equal(
    verifyPackedDualSpinRobustCorrelatedEchoArtifact(request, p).status,
    'verified-dual-robust-correlated-echo-artifact',
  );
  const bad = structuredClone(p);
  bad.certificate.sharedTimingDigest = 'forged';
  assert.equal(
    verifyPackedDualSpinRobustCorrelatedEchoArtifact(request, bad).status,
    'proof-mismatch',
  );
  assert.equal(
    compilePackedDualSpinRobustCorrelatedEchoArtifact({
      ...request,
      maximumWorstContrastVariance: f(0),
    }).status,
    'dual-robust-echo-worst-variance-cap-not-met',
  );
});
