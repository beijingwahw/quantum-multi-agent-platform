import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type PackedDualSpinRepeatedFaultArtifactRequest } from '../src/core/qpu/packed-dual-spin-repeated-fault-artifact.js';
import {
  compilePackedDualSpinDecoderEnvelopeArtifact,
  type PackedDualSpinDecoderEnvelopeArtifactRequest,
} from '../src/core/qpu/packed-dual-spin-decoder-envelope-artifact.js';
import { verifyPackedDualSpinDecoderEnvelopeArtifact } from '../src/core/qpu/packed-dual-spin-decoder-envelope-artifact-replay.js';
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

test('actual original timing bound independent declared MAP envelope distinguishes certified cap from undecided tail', () => {
  const zero = { numerator: 0, denominator: 1 },
    noisy = { numerator: 1, denominator: 100 };
  const req: PackedDualSpinDecoderEnvelopeArtifactRequest = {
    repeated: r,
    noise: {
      faultProbabilityByKind: { prep: noisy, gate: noisy, idle: noisy, measurement: noisy },
      maxRationalBits: 4096,
      maximumDecoderWork: 10000000,
      maximumDetectorCosetEntries: 10000,
    },
    maximumIndependentDecoderWork: 10000000,
    maximumDeclaredOptimalLogicalFailure: { numerator: 1, denominator: 1 },
  };
  const p = compilePackedDualSpinDecoderEnvelopeArtifact(req);
  assert.ok(p.certificate);
  assert.equal(p.certificate.risk.classification, 'declared-model-risk-cap-certified');
  assert.equal(
    verifyPackedDualSpinDecoderEnvelopeArtifact(req, p).status,
    'verified-packed-dual-spin-declared-decoder-envelope-artifact',
  );
  assert.notEqual(p.certificate.risk.unexaminedTailMass.numerator, '0');
  const cap = p.certificate.risk.lower;
  const edge = { ...req, maximumDeclaredOptimalLogicalFailure: cap },
    e = compilePackedDualSpinDecoderEnvelopeArtifact(edge);
  assert.equal(e.certificate?.risk.classification, 'declared-model-risk-cap-undecided');
  const noiseless = {
    ...req,
    noise: {
      ...req.noise,
      faultProbabilityByKind: { prep: zero, gate: zero, idle: zero, measurement: zero },
    },
    maximumDeclaredOptimalLogicalFailure: zero,
  };
  const clean = compilePackedDualSpinDecoderEnvelopeArtifact(noiseless);
  assert.equal(clean.certificate?.risk.classification, 'declared-model-risk-cap-certified');
  assert.equal(clean.certificate?.risk.upper.numerator, '0');
  const bad = structuredClone(p);
  bad.certificate.risk.classification = 'declared-model-risk-cap-excluded';
  assert.equal(verifyPackedDualSpinDecoderEnvelopeArtifact(req, bad).status, 'proof-mismatch');
});
