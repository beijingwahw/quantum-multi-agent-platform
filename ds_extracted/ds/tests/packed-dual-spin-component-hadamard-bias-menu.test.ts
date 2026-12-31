import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type PackedDualSpinRepeatedFaultArtifactRequest } from '../src/core/qpu/packed-dual-spin-repeated-fault-artifact.js';
import {
  selectPackedDualSpinComponentHadamardBiasMenu,
  type PackedDualSpinComponentHadamardBiasMenuRequest,
} from '../src/core/qpu/packed-dual-spin-component-hadamard-bias-menu.js';
import { verifyPackedDualSpinComponentHadamardBiasMenu } from '../src/core/qpu/packed-dual-spin-component-hadamard-bias-menu-replay.js';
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

test('actual original dual rail component H mask retains verified transformed timing; mixed mask remains unknown', () => {
  const zero = { numerator: 0, denominator: 1 },
    req: PackedDualSpinComponentHadamardBiasMenuRequest = {
      original: r,
      noise: {
        faultProbabilityByKind: { prep: zero, gate: zero, idle: zero, measurement: zero },
        maxRationalBits: 4096,
        maximumDecoderWork: 10000000,
        maximumDetectorCosetEntries: 10000,
      },
      maximumDeclaredOptimalLogicalFailure: zero,
      maximumIndependentDecoderWork: 10000000,
      maximumIndependentOrderWork: 100000,
      maximumIndependentSymplecticWork: 100000,
      maximumAggregateDeclaredWork: 1000000000,
      candidates: [
        { id: 'identity', flippedDataIds: [] },
        { id: 'component', flippedDataIds: ['a', 'b'] },
        { id: 'partial', flippedDataIds: ['a'] },
      ],
    };
  const p = selectPackedDualSpinComponentHadamardBiasMenu(req);
  assert.ok(p.certificate);
  assert.equal(p.certificate.rows[0]!.classification, 'declared-model-risk-cap-certified');
  assert.equal(p.certificate.rows[1]!.classification, 'declared-model-risk-cap-certified');
  assert.equal(
    p.certificate.rows[2]!.classification,
    'component-Hadamard-abstract-deformation-withheld',
  );
  assert.throws(
    () =>
      selectPackedDualSpinComponentHadamardBiasMenu({
        ...req,
        maximumDeclaredOptimalLogicalFailure: { numerator: -1, denominator: 1 },
        candidates: [req.candidates[2]!],
      }),
    /cap outside/,
  );
  assert.equal(p.certificate.selectedId, 'identity');
  assert.equal(p.certificate.declaredModelRiskMinimumAmongAllCandidatesEstablished, false);
  assert.equal(
    verifyPackedDualSpinComponentHadamardBiasMenu(req, p).status,
    'independently-verified-declared-dual-spin-component-Hadamard-bias-menu',
  );
  const bad = structuredClone(p);
  bad.certificate.rows[2]!.classification = 'declared-model-risk-cap-certified';
  assert.equal(verifyPackedDualSpinComponentHadamardBiasMenu(req, bad).status, 'proof-mismatch');
});

test('declared phase-only data idle fault bias distinguishes actual component H candidate envelopes', () => {
  const zero = { numerator: 0, denominator: 1 },
    one = { numerator: 1, denominator: 1 },
    small = { numerator: 1, denominator: 100 };
  const req: PackedDualSpinComponentHadamardBiasMenuRequest = {
    original: r,
    noise: {
      faultProbabilityByKind: { prep: zero, gate: zero, idle: small, measurement: zero },
      conditionalPauliProbabilitiesByKind: { idle: [zero, one, zero] },
      maxRationalBits: 4096,
      maximumDecoderWork: 10000000,
      maximumDetectorCosetEntries: 10000,
    },
    maximumDeclaredOptimalLogicalFailure: one,
    maximumIndependentDecoderWork: 10000000,
    maximumIndependentOrderWork: 100000,
    maximumIndependentSymplecticWork: 100000,
    maximumAggregateDeclaredWork: 1000000000,
    candidates: [
      { id: 'identity', flippedDataIds: [] },
      { id: 'component', flippedDataIds: ['a', 'b'] },
    ],
  };
  const p = selectPackedDualSpinComponentHadamardBiasMenu(req);
  assert.ok(p.certificate);
  const [a, b] = p.certificate.rows;
  assert.ok(a?.risk && b?.risk);
  assert.ok(
    BigInt(a.risk.upper.numerator) * BigInt(b.risk.lower.denominator) <
      BigInt(b.risk.lower.numerator) * BigInt(a.risk.upper.denominator),
  );
  assert.equal(p.certificate.selectedId, 'identity');
  assert.equal(p.certificate.declaredModelRiskMinimumAmongAllCandidatesEstablished, true);
  assert.equal(
    verifyPackedDualSpinComponentHadamardBiasMenu(req, p).status,
    'independently-verified-declared-dual-spin-component-Hadamard-bias-menu',
  );
});
