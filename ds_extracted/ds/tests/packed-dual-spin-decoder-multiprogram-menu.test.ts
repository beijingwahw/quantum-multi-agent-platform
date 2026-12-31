import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PackedDualSpinRepeatedFaultArtifactRequest } from '../src/core/qpu/packed-dual-spin-repeated-fault-artifact.js';
import type { PackedDualSpinRepeatedFaultMenuRequest } from '../src/core/qpu/packed-dual-spin-repeated-fault-menu.js';
import {
  selectPackedDualSpinDecoderMultiprogramMenu,
  type PackedDualSpinDecoderMultiprogramMenuRequest,
} from '../src/core/qpu/packed-dual-spin-decoder-multiprogram-menu.js';
import { verifyPackedDualSpinDecoderMultiprogramMenu } from '../src/core/qpu/packed-dual-spin-decoder-multiprogram-menu-replay.js';
import { compilePackedDualSpinDecoderEnvelopeArtifact } from '../src/core/qpu/packed-dual-spin-decoder-envelope-artifact.js';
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

const menu: PackedDualSpinRepeatedFaultMenuRequest = {
  common: {
    dataIds: placement.dataIds,
    checks: [
      { id: 'x', basis: 'X', dataIds: ['a', 'b'] },
      { id: 'z', basis: 'Z', dataIds: ['c'] },
    ],
    repetitions: 2,
    minimumRestrictedDetectorFaultWeight: 1,
    maximumPackedDotCount: 12,
    maximumCycleTicks: 100,
    maximumAncillaLifetimeTicks: 100,
  },
  candidates: [{ id: 'fast', plan: r }],
  maximumAggregateDeclaredWork: 100000000,
};

test('uncertain first task risk cap is kept visible and excluded from exact certified resource optimization', () => {
  const noisy = { numerator: 1, denominator: 100 },
    model = {
      noise: {
        faultProbabilityByKind: { prep: noisy, gate: noisy, idle: noisy, measurement: noisy },
        maxRationalBits: 4096,
        maximumDecoderWork: 10000000,
        maximumDetectorCosetEntries: 10000,
      },
      maximumIndependentDecoderWork: 10000000,
      maximumDeclaredOptimalLogicalFailure: { numerator: 1, denominator: 1 },
    };
  const bound = compilePackedDualSpinDecoderEnvelopeArtifact({ ...model, repeated: r });
  assert.ok(bound.certificate);
  const request: PackedDualSpinDecoderMultiprogramMenuRequest = {
    tasks: [
      {
        id: 'first',
        menu,
        decoder: { ...model, maximumDeclaredOptimalLogicalFailure: bound.certificate.risk.lower },
      },
      { id: 'second', menu, decoder: model },
    ],
    maximumTotalPackedDots: 30,
    maximumConcurrentJobs: 1,
    maximumAggregateDeclaredWork: 1000000000,
    maximumStates: 100,
    maximumTransitions: 1000,
    maximumIndependentChoicePopulation: 1000,
  };
  const p = selectPackedDualSpinDecoderMultiprogramMenu(request);
  assert.ok(p.certificate);
  assert.equal(
    p.certificate.proofs[0]!.riskRows[0]!.classification,
    'declared-model-risk-cap-undecided',
  );
  assert.equal(
    p.certificate.proofs[1]!.riskRows[0]!.classification,
    'declared-model-risk-cap-certified',
  );
  assert.deepEqual(p.certificate.ledger.admissionVector, [false, true]);
  assert.equal(p.certificate.globalAcrossWithheldCandidatesEstablished, false);
  assert.equal(
    verifyPackedDualSpinDecoderMultiprogramMenu(request, p).status,
    'independently-verified-declared-dual-spin-decoder-multiprogram-menu',
  );
  const bad = structuredClone(p);
  bad.certificate.proofs[0]!.riskRows[0]!.classification = 'declared-model-risk-cap-certified';
  assert.equal(verifyPackedDualSpinDecoderMultiprogramMenu(request, bad).status, 'proof-mismatch');
  const malformed = {
    ...request,
    tasks: [
      {
        ...request.tasks[0]!,
        menu: { ...menu, common: { ...menu.common, maximumPackedDotCount: 1 } },
        decoder: {
          ...model,
          noise: {
            ...model.noise,
            faultProbabilityByKind: {
              ...model.noise.faultProbabilityByKind,
              idle: { numerator: 2, denominator: 1 },
            },
          },
        },
      },
    ],
  };
  assert.throws(
    () => selectPackedDualSpinDecoderMultiprogramMenu(malformed),
    /occurrence probability/,
  );
  assert.equal(verifyPackedDualSpinDecoderMultiprogramMenu(malformed, p).status, 'proof-mismatch');
});
