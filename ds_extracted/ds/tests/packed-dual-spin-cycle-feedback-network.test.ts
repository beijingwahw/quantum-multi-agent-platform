import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type PackedDualSpinRepeatedFaultArtifactRequest } from '../src/core/qpu/packed-dual-spin-repeated-fault-artifact.js';
import { type PackedDualSpinDecoderFeedbackArtifactRequest } from '../src/core/qpu/packed-dual-spin-decoder-feedback-artifact.js';
import {
  compilePackedDualSpinCycleFeedbackNetwork,
  type PackedDualSpinCycleFeedbackNetworkRequest,
} from '../src/core/qpu/packed-dual-spin-cycle-feedback-network.js';
import { verifyPackedDualSpinCycleFeedbackNetwork } from '../src/core/qpu/packed-dual-spin-cycle-feedback-network-replay.js';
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
test('actual timed portable decoder service and payload bind shared cycle feedback contention', () => {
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
  const input: PackedDualSpinCycleFeedbackNetworkRequest = {
    jobs: ['a', 'b'].map((id) => ({
      id,
      originTick: 0,
      feedback,
      declaredSyndromeFrameOverheadBytes: 1,
      declaredDecoderStartupTicks: 3,
      declaredReturnFrameBytes: 1,
      declaredWaitAfterRecordReadyTicks: 0,
    })),
    architecture: {
      tickNanoseconds: 10,
      ingress: { bitsPerSecond: 100e9, propagationTicks: 1 },
      egress: { bitsPerSecond: 100e9, propagationTicks: 1 },
      decoderLanes: 2,
      runtimeProcessingDelayTicks: 1,
      maximumWork: 10000,
    },
  };
  const p = compilePackedDualSpinCycleFeedbackNetwork(input);
  assert.ok(p.certificate);
  assert.equal(p.certificate.admission.admittedOnDeclaredModels, true);
  const first = p.certificate.proofs[0]!,
    packet = p.certificate.networkRequest.packets[0]!;
  assert.equal(packet.syndromeBytes, Math.ceil(first.originalDetectorBitCount / 8) + 1);
  assert.equal(packet.decoderServiceTicks, Number(first.originalPortableServiceTicks) + 3);
  const limit = Number(p.certificate.networkReplay.certificate.latestFeedbackValidTick);
  const common = {
      ...input,
      jobs: input.jobs.map((j) => ({
        ...j,
        feedback: { ...j.feedback, latestDeclaredFeedbackCompleteTick: limit },
      })),
    },
    constrained = { ...common, architecture: { ...common.architecture, decoderLanes: 1 } },
    q = compilePackedDualSpinCycleFeedbackNetwork(constrained),
    w = compilePackedDualSpinCycleFeedbackNetwork(common);
  assert.equal(w.certificate?.admission.admittedOnDeclaredModels, true);
  assert.equal(q.certificate?.admission.allDeclaredRiskCapsCertified, true);
  assert.equal(q.certificate?.admission.allStandaloneDeclaredDeadlinesMet, true);
  assert.equal(q.certificate?.admission.allNetworkDeclaredDeadlinesMet, false);
  assert.deepEqual(q.certificate?.admission.missedFeedbackIds, ['b']);
  assert.equal(
    verifyPackedDualSpinCycleFeedbackNetwork(constrained, q).status,
    'verified-declared-dual-spin-cycle-feedback-network',
  );
  const tampered = structuredClone(q);
  Object.defineProperty(tampered.certificate!.networkRequest.packets[1]!, 'syndromeBytes', {
    value: 999,
  });
  assert.equal(
    verifyPackedDualSpinCycleFeedbackNetwork(constrained, tampered).status,
    'proof-mismatch',
  );
  assert.equal(
    verifyPackedDualSpinCycleFeedbackNetwork(
      { ...constrained, jobs: constrained.jobs.map((j, i) => ({ ...j, originTick: i })) },
      q,
    ).status,
    'proof-mismatch',
  );
});
