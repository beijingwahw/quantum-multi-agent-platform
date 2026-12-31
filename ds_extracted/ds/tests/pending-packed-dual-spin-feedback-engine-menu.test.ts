import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type PackedDualSpinRepeatedFaultArtifactRequest } from '../src/core/qpu/packed-dual-spin-repeated-fault-artifact.js';
import { type PackedDualSpinDecoderFeedbackArtifactRequest } from '../src/core/qpu/packed-dual-spin-decoder-feedback-artifact.js';
import { type PackedDualSpinFeedbackEngineMenuRequest } from '../src/core/qpu/packed-dual-spin-feedback-engine-menu.js';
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

test('actual complete highest-ready tier caps shared feedback admission by live spare task concurrency', () => {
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
  const scheduler = new QuantumScheduler({
    scheduling: { autoSchedule: false, maxConcurrentTasks: 1 },
  });
  try {
    const first = scheduler.submitTask(makeTask('shared-feedback-first', 'quantum', 'critical')),
      second = scheduler.submitTask(makeTask('shared-feedback-second', 'quantum', 'critical'));
    const req: PackedDualSpinFeedbackEngineMenuRequest = {
      engines: [
        { id: 'e0', availableTick: 0 },
        { id: 'e1', availableTick: 0 },
      ],
      tasks: [
        { id: second.id, feedback, eligibleEngineIds: ['e0', 'e1'] },
        { id: first.id, feedback, eligibleEngineIds: ['e0', 'e1'] },
      ],
      maximumConcurrentJobs: 2,
      declaredEngineDispatchOverheadTicks: 1,
      maximumAggregateDeclaredWork: 1000000000,
      maximumStates: 1000,
      maximumTransitions: 10000,
      maximumIndependentScheduleWork: 10000,
    };
    const p = scheduler.inspectPendingPackedDualSpinFeedbackEngineMenu(req);
    assert.equal(p.model.maximumConcurrentJobs, 1);
    assert.equal(p.replay.certificate?.ledger.selected.length, 1);
    assert.equal(p.replay.certificate?.ledger.selected[0]!.jobId, p.highestTierTaskIds[0]);
    const selected = p.replay.certificate.ledger.selected[0]!.jobId,
      other = p.highestTierTaskIds.find((x) => x !== selected)!;
    const proof = p.certificate.certificate?.proofs.find((x) => x.taskId === selected)?.feedback
      .certificate?.lookup.certificate;
    assert.ok(proof);
    const record = proof.bytecodeRequest.policy.entries[0]!;
    assert.equal(
      scheduler.resolvePendingPackedDualSpinFeedbackEngineRecord(selected, req, p, record.record)
        .action,
      record.action,
    );
    assert.equal(
      scheduler.resolvePendingPackedDualSpinFeedbackEngineRecord(other, req, p, record.record)
        .action,
      null,
    );
    assert.throws(
      () =>
        scheduler.inspectPendingPackedDualSpinFeedbackEngineMenu({
          ...req,
          tasks: [req.tasks[0]!],
        }),
      /complete actual highest/,
    );
    scheduler.submitTask(makeTask('new critical shared feedback', 'quantum', 'critical'));
    assert.equal(
      scheduler.resolvePendingPackedDualSpinFeedbackEngineRecord(selected, req, p, record.record)
        .action,
      null,
    );
    assert.ok(scheduler.getTasks().every((t) => t.status === 'pending'));
    assert.deepEqual(scheduler.checkInvariants(), []);
  } finally {
    scheduler.shutdown();
  }
});
