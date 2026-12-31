import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PackedSpinRailDeclaredPauliFaultCensusRequest } from '../src/research/packed-spin-rail-declared-pauli-fault-census.js';
import { compilePackedSpinRailFaultScreenArtifact } from '../src/core/qpu/packed-spin-rail-fault-screen-artifact.js';
import { verifyPackedSpinRailFaultScreenArtifact } from '../src/core/qpu/packed-spin-rail-fault-screen-artifact-replay.js';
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

test('compile exact packed rail plan only under independently verified restricted fault threshold, never full distance', () => {
  const request = {
    census: r,
    maximumIndependentFaultWork: 1000000,
    minimumRestrictedSilentLogicalFaultWeight: 1,
  };
  const p = compilePackedSpinRailFaultScreenArtifact(request);
  assert.ok(p.certificate);
  assert.equal(p.certificate.restrictedSilentLogicalFaultWeightLowerBound, 1);
  assert.equal(p.certificate.fullCircuitDistanceEstablished, false);
  assert.equal(p.certificate.gateStops.flatMap((x) => x.directedCNOTs).length, 4);
  assert.equal(
    verifyPackedSpinRailFaultScreenArtifact(request, p).status,
    'verified-packed-spin-rail-restricted-fault-screen-artifact',
  );
  assert.equal(
    compilePackedSpinRailFaultScreenArtifact({
      ...request,
      minimumRestrictedSilentLogicalFaultWeight: 2,
    }).status,
    'packed-spin-rail-restricted-fault-threshold-not-met',
  );
  const bad = structuredClone(p);
  bad.certificate.resources.cycleTicks++;
  assert.equal(verifyPackedSpinRailFaultScreenArtifact(request, bad).status, 'proof-mismatch');
});
