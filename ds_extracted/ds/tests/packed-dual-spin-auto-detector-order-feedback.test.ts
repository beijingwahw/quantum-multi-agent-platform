import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type PackedDualSpinRepeatedFaultArtifactRequest } from '../src/core/qpu/packed-dual-spin-repeated-fault-artifact.js';
import {
  compilePackedDualSpinAutoDetectorOrderFeedback,
  type PackedDualSpinAutoDetectorOrderFeedbackRequest,
} from '../src/core/qpu/packed-dual-spin-auto-detector-order-feedback.js';
import {
  verifyPackedDualSpinAutoDetectorOrderFeedback,
  resolveVerifiedPackedDualSpinAutoDetectorOrderFeedbackRecord,
} from '../src/core/qpu/packed-dual-spin-auto-detector-order-feedback-replay.js';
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

test('actual timed dual-spin decoder autonomously derives original detector bit order candidates and resolves original word', () => {
  const zero = { numerator: 0, denominator: 1 },
    req: PackedDualSpinAutoDetectorOrderFeedbackRequest = {
      risk: {
        repeated: r,
        noise: {
          faultProbabilityByKind: { prep: zero, gate: zero, idle: zero, measurement: zero },
          maxRationalBits: 4096,
          maximumDecoderWork: 10000000,
          maximumDetectorCosetEntries: 10000,
        },
        maximumIndependentDecoderWork: 10000000,
        maximumDeclaredOptimalLogicalFailure: zero,
      },
      lookup: {
        maximumDagNodes: 100,
        maximumDagWork: 10000,
        maximumEncodedBytes: 10000,
        bitTestTicks: 2,
        terminalServiceTicks: 1,
        maximumAggregateDeclaredWork: 100000,
      },
      declaredTerminalDetectorReadyDelayTicks: 3,
      latestDeclaredFeedbackCompleteTick: 1000,
    };
  const p = compilePackedDualSpinAutoDetectorOrderFeedback(req);
  assert.ok(p.certificate);
  assert.equal(p.certificate.admission.admittedOnDeclaredModels, true);
  assert.ok(p.certificate.derivationReplay.certificate.candidates.length >= 2);
  assert.equal(
    verifyPackedDualSpinAutoDetectorOrderFeedback(req, p).status,
    'verified-declared-dual-spin-auto-detector-order-feedback',
  );
  assert.equal(
    resolveVerifiedPackedDualSpinAutoDetectorOrderFeedbackRecord(req, p, '000000').status,
    'verified-known-policy-record',
  );
  assert.equal(
    resolveVerifiedPackedDualSpinAutoDetectorOrderFeedbackRecord(req, p, '111111').action,
    null,
  );
  const bad = structuredClone(p);
  Object.defineProperty(bad.certificate.request.lookup.candidates[0]!.bitOrder, '0', { value: 5 });
  assert.equal(verifyPackedDualSpinAutoDetectorOrderFeedback(req, bad).status, 'proof-mismatch');
});
