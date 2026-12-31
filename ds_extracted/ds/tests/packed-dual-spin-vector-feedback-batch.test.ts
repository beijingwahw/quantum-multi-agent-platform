import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type PackedDualSpinRepeatedFaultArtifactRequest } from '../src/core/qpu/packed-dual-spin-repeated-fault-artifact.js';
import { type PackedDualSpinDecoderFeedbackArtifactRequest } from '../src/core/qpu/packed-dual-spin-decoder-feedback-artifact.js';
import {
  compilePackedDualSpinVectorFeedbackBatch,
  type PackedDualSpinVectorFeedbackBatchRequest,
} from '../src/core/qpu/packed-dual-spin-vector-feedback-batch.js';
import { verifyPackedDualSpinVectorFeedbackBatch } from '../src/core/qpu/packed-dual-spin-vector-feedback-batch-replay.js';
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

test('actual timing-bound vector decoder batch verifies identical portable policy and withholds unknown/late records', () => {
  const zero = { numerator: 0, denominator: 1 },
    feedback: PackedDualSpinDecoderFeedbackArtifactRequest = {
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
      },
      declaredTerminalDetectorReadyDelayTicks: 3,
      latestDeclaredFeedbackCompleteTick: 1000,
    };
  const request: PackedDualSpinVectorFeedbackBatchRequest = {
    feedback,
    records: [
      {
        id: 'r0',
        detectorRecord: '000000',
        extraDeclaredReadyTicks: 0,
        latestDeclaredCompleteTick: 1000,
      },
      {
        id: 'r1',
        detectorRecord: '000000',
        extraDeclaredReadyTicks: 2,
        latestDeclaredCompleteTick: 1000,
      },
    ],
    vectorWidth: 2,
    grouping: 'same-bit-index-variable-node-gather',
    maximumVectorWork: 10000,
    declaredBatchDispatchTicks: 1,
    declaredPacketIssueTicks: 2,
    declaredTerminalTicksPerRecord: 1,
  };
  const p = compilePackedDualSpinVectorFeedbackBatch(request);
  assert.ok(p.certificate);
  assert.equal(p.certificate.admission.admittedOnDeclaredRecordsAndModels, true);
  assert.ok(p.certificate.admission.vectorPackets < p.certificate.admission.scalarBitTests);
  assert.equal(
    verifyPackedDualSpinVectorFeedbackBatch(request, p).status,
    'verified-declared-dual-spin-vector-feedback-batch',
  );
  const unknown = {
      ...request,
      records: [request.records[0]!, { ...request.records[1]!, detectorRecord: '111111' }],
    },
    q = compilePackedDualSpinVectorFeedbackBatch(unknown);
  assert.equal(q.certificate?.admission.allDeclaredRecordsKnown, false);
  assert.equal(q.certificate?.admission.admittedOnDeclaredRecordsAndModels, false);
  const late = {
      ...request,
      records: [{ ...request.records[0]!, latestDeclaredCompleteTick: 0 }, request.records[1]!],
    },
    v = compilePackedDualSpinVectorFeedbackBatch(late);
  assert.equal(v.certificate?.admission.declaredBatchDeadlineMet, false);
});
