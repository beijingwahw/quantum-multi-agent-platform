import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  censusPackedSpinRailDeclaredPauliFaults,
  type PackedSpinRailDeclaredPauliFaultCensusRequest,
} from '../src/research/packed-spin-rail-declared-pauli-fault-census.js';
import { verifyPackedSpinRailDeclaredPauliFaultCensus } from '../src/research/packed-spin-rail-declared-pauli-fault-census-replay.js';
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
test('actual declared after-CNOT fault census identifies silent logical Z in bit-flip repetition CSS code and verifies all distinct locations', () => {
  const p = censusPackedSpinRailDeclaredPauliFaults(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.minimumSilentLogicalFaultWeight, 1);
  assert.ok(p.certificate.witness);
  assert.deepEqual(
    p.certificate.rows.map((x) => x.total),
    [60, 1350],
  );
  assert.ok(p.certificate.rows[0]!.silentNontrivialLogical > 0);
  assert.equal(
    verifyPackedSpinRailDeclaredPauliFaultCensus(r, p, 1000000).status,
    'verified-declared-one-round-Pauli-fault-census',
  );
  const bad = structuredClone(p);
  bad.certificate.rows[0]!.silentNontrivialLogical = 0;
  assert.equal(
    verifyPackedSpinRailDeclaredPauliFaultCensus(r, bad, 1000000).status,
    'proof-mismatch',
  );
  assert.equal(
    verifyPackedSpinRailDeclaredPauliFaultCensus(r, p, 1).status,
    'independent-packed-spin-fault-work-withheld',
  );
  assert.equal(
    censusPackedSpinRailDeclaredPauliFaults({ ...r, maximumFaultCombinations: 10 }).status,
    'packed-spin-fault-census-work-withheld',
  );
});
