import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PackedSpinRailDeclaredPauliFaultCensusRequest } from '../src/research/packed-spin-rail-declared-pauli-fault-census.js';
import { compilePackedSpinRailDeclaredResourceNoiseArtifact } from '../src/core/qpu/packed-spin-rail-declared-resource-noise-artifact.js';
import { verifyPackedSpinRailDeclaredResourceNoiseArtifact } from '../src/core/qpu/packed-spin-rail-declared-resource-noise-artifact-replay.js';
const r: PackedSpinRailDeclaredPauliFaultCensusRequest = {
  observable: {
    timing: {
      readout: {
        placement: {
          dataIds: ['a', 'b', 'c'],
          conveyorRails: [{ id: 'r', checkIds: ['z0', 'z1'] }],
          interactions: [
            { id: 'za', dataId: 'a', checkId: 'z0' },
            { id: 'zb0', dataId: 'b', checkId: 'z0' },
            { id: 'zb1', dataId: 'b', checkId: 'z1' },
            { id: 'zc', dataId: 'c', checkId: 'z1' },
          ],
          maximumWidth: 6,
          maximumPackedDotCount: 12,
          maximumPlacements: 100,
          maximumWork: 10000,
        },
        conveyorRailId: 'r',
        initialOffset: 0,
        eligibleReadoutOffsets: [0],
        sensorWindowPitch: 3,
        availableSensorWindows: [0],
        capacityPerWindowPerStop: 2,
        maximumStops: 3,
        maximumSequences: 100,
        maximumMatchingWork: 10000,
        maximumIndependentPlacementWork: 10000,
      },
      checkOrders: [
        { checkId: 'z0', basis: 'Z', interactionIds: ['za', 'zb0'] },
        { checkId: 'z1', basis: 'Z', interactionIds: ['zb1', 'zc'] },
      ],
      dataOrders: [
        { dataId: 'a', initialBasis: 'Z', interactionIds: ['za'] },
        { dataId: 'b', initialBasis: 'Z', interactionIds: ['zb0', 'zb1'] },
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
    maximumObservableWork: 10000,
  },
  maximumIndependentObservableWork: 100000,
  maximumFaultWeight: 2,
  maximumFaultCombinations: 10000,
  maximumWork: 1000000,
};

const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
test('same verified resource schedule binds restricted Pauli threshold and separately declared correlated phase cap', () => {
  const timing = r.observable.timing,
    request = {
      faultScreen: {
        census: r,
        maximumIndependentFaultWork: 1000000,
        minimumRestrictedSilentLogicalFaultWeight: 1,
      },
      echoOptimization: {
        base: {
          timing,
          maximumIndependentTimingWork: 100000,
          rhoPosition: f(0),
          rhoRail: f(0),
          rhoTime: f(0),
          stationarySampleVariance: f(1, 100),
          contrast: ['a', 'b', 'c', 'z0', 'z1'].map((qubitId) => ({ qubitId, weight: 1 })),
          maximumSampleTicks: 100,
          maximumExposures: 1000,
          maxRationalBits: 1024,
          maximumCovarianceWork: 1000000,
        },
        eligibleToggles: [{ qubitId: 'a', tick: 0 }],
        maximumTotalEchoes: 1,
        maximumEchoesPerQubit: 1,
        maximumSelections: 10,
        maximumSearchWork: 1000000,
        maximumIndependentLedgerWork: 1000000,
      },
      maximumIndependentEchoWork: 1000000,
      maximumDeclaredContrastVariance: f(100),
    };
  const p = compilePackedSpinRailDeclaredResourceNoiseArtifact(request);
  assert.ok(p.certificate);
  assert.equal(p.certificate.restrictedSilentLogicalFaultWeightLowerBound, 1);
  assert.equal(p.certificate.jointPhysicalLogicalErrorRateEstablished, false);
  assert.equal(
    verifyPackedSpinRailDeclaredResourceNoiseArtifact(request, p).status,
    'verified-packed-spin-rail-declared-resource-noise-artifact',
  );
  assert.equal(
    compilePackedSpinRailDeclaredResourceNoiseArtifact({
      ...request,
      maximumDeclaredContrastVariance: f(0),
    }).status,
    'packed-spin-declared-contrast-variance-cap-not-met',
  );
  const bad = structuredClone(p);
  bad.certificate.sharedTimingDigest = 'forged';
  assert.equal(
    verifyPackedSpinRailDeclaredResourceNoiseArtifact(request, bad).status,
    'proof-mismatch',
  );
  assert.throws(
    () =>
      compilePackedSpinRailDeclaredResourceNoiseArtifact({
        ...request,
        echoOptimization: {
          ...request.echoOptimization,
          base: { ...request.echoOptimization.base, timing: { ...timing, gateTicks: 3 } },
        },
      }),
    /identical timing/,
  );
});
