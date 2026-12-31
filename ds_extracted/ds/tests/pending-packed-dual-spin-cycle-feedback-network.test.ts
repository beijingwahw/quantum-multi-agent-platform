import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type PackedDualSpinRepeatedFaultArtifactRequest } from '../src/core/qpu/packed-dual-spin-repeated-fault-artifact.js';
import { type PackedDualSpinDecoderFeedbackArtifactRequest } from '../src/core/qpu/packed-dual-spin-decoder-feedback-artifact.js';
import { type PackedDualSpinCycleFeedbackNetworkRequest } from '../src/core/qpu/packed-dual-spin-cycle-feedback-network.js';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeTask } from './helpers/fixtures.js';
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
test('actual complete ready tier requires spare capacity and verified shared cycle network', () => {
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
  for (const spare of [1, 2]) {
    const scheduler = new QuantumScheduler({
      scheduling: { autoSchedule: false, maxConcurrentTasks: spare },
    });
    try {
      const a = scheduler.submitTask(makeTask('cycle-a', 'quantum', 'critical')),
        b = scheduler.submitTask(makeTask('cycle-b', 'quantum', 'critical'));
      scheduler.submitTask(makeTask('cycle-low', 'quantum', 'low'));
      const input: PackedDualSpinCycleFeedbackNetworkRequest = {
        jobs: [b.id, a.id].map((id) => ({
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
      assert.throws(
        () =>
          scheduler.inspectPendingPackedDualSpinCycleFeedbackNetwork({
            ...input,
            jobs: input.jobs.slice(0, 1),
          }),
        /complete actual highest/,
      );
      const p = scheduler.inspectPendingPackedDualSpinCycleFeedbackNetwork(input);
      assert.deepEqual(
        p.model.jobs.map((j) => j.id),
        p.highestTierTaskIds,
      );
      assert.equal(p.liveAdmissionCap, spare);
      assert.equal(p.replay.certificate?.admission.admittedOnDeclaredModels, true);
      assert.equal(p.admittedOnDeclaredCurrentTier, spare === 2);
      assert.equal(
        Boolean(
          scheduler.revalidatePendingPackedDualSpinCycleFeedbackNetwork(input, p).certificate,
        ),
        spare === 2,
      );
      scheduler.submitTask(makeTask('new critical cycle', 'quantum', 'critical'));
      assert.equal(
        scheduler.revalidatePendingPackedDualSpinCycleFeedbackNetwork(input, p).certificate,
        null,
      );
      assert.ok(scheduler.getTasks().every((t) => t.status === 'pending'));
      assert.deepEqual(scheduler.checkInvariants(), []);
    } finally {
      scheduler.shutdown();
    }
  }
});
