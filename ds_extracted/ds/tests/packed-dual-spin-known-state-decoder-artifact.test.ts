import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type PackedDualSpinRepeatedFaultArtifactRequest } from '../src/core/qpu/packed-dual-spin-repeated-fault-artifact.js';
import {
  compilePackedDualSpinKnownStateDecoderArtifact,
  type PackedDualSpinKnownStateDecoderArtifactRequest,
} from '../src/core/qpu/packed-dual-spin-known-state-decoder-artifact.js';
import { verifyPackedDualSpinKnownStateDecoderArtifact } from '../src/core/qpu/packed-dual-spin-known-state-decoder-artifact-replay.js';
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

test('actual timed original dual spin known logical plus pure-X idle model preserves separate unknown logical risk', () => {
  const zero = { numerator: 0, denominator: 1 },
    one = { numerator: 1, denominator: 1 },
    small = { numerator: 1, denominator: 100 };
  const req: PackedDualSpinKnownStateDecoderArtifactRequest = {
    repeated: r,
    noise: {
      faultProbabilityByKind: {
        prep: zero,
        gate: zero,
        idle: small,
        measurement: zero,
      },
      conditionalPauliProbabilitiesByKind: { idle: [one, zero, zero] },
      maxRationalBits: 4096,
      maximumDecoderWork: 10000000,
      maximumDetectorCosetEntries: 10000,
    },
    maximumIndependentDecoderWork: 10000000,
    maximumStateWork: 10000000,
    knownLogicalStateGenerators: [{ x: '100', z: '000' }],
    maximumDeclaredKnownStateFailure: one,
  };
  const p = compilePackedDualSpinKnownStateDecoderArtifact(req);
  assert.ok(p.certificate);
  assert.equal(p.certificate.risk.classification, 'declared-known-state-risk-cap-certified');
  const a = p.certificate.risk.knownStateUpper,
    b = p.certificate.risk.unknownLogicalLower;
  assert.ok(
    BigInt(a.numerator) * BigInt(b.denominator) < BigInt(b.numerator) * BigInt(a.denominator),
  );
  assert.equal(p.certificate.generalUnknownLogicalStateAdmissionEstablished, false);
  assert.equal(
    verifyPackedDualSpinKnownStateDecoderArtifact(req, p).status,
    'verified-declared-dual-spin-known-state-decoder-artifact',
  );
});
