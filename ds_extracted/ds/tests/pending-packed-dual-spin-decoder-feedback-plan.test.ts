import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type PackedDualSpinRepeatedFaultArtifactRequest } from '../src/core/qpu/packed-dual-spin-repeated-fault-artifact.js';
import { type PackedDualSpinDecoderFeedbackArtifactRequest } from '../src/core/qpu/packed-dual-spin-decoder-feedback-artifact.js';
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

test('live highest-ready declared feedback plan resolves known bytecode action only if risk and deadline both certify', () => {
  const zero = { numerator: 0, denominator: 1 },
    req: PackedDualSpinDecoderFeedbackArtifactRequest = {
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
    const high = scheduler.submitTask(makeTask('feedback-high', 'quantum', 'critical')),
      low = scheduler.submitTask(makeTask('feedback-low', 'quantum', 'low'));
    assert.throws(
      () => scheduler.inspectPendingPackedDualSpinDecoderFeedbackPlan(low.id, req),
      /below the current highest/,
    );
    const p = scheduler.inspectPendingPackedDualSpinDecoderFeedbackPlan(high.id, req);
    assert.ok(p.certificate.certificate?.lookup.certificate);
    assert.equal(p.admittedOnDeclaredModels, true);
    const record = p.certificate.certificate.lookup.certificate.bytecodeRequest.policy.entries[0]!;
    assert.equal(
      scheduler.resolvePendingPackedDualSpinDecoderFeedbackRecord(high.id, req, p, record.record)
        .action,
      record.action,
    );
    const frame = scheduler.materializePendingPackedDualSpinDecoderFeedbackFrameIntent(
      high.id,
      req,
      p,
      record.record,
    );
    assert.equal(frame.status, 'materialized-current-pending-declared-spin-Pauli-frame-intent');
    assert.deepEqual(frame.certificate?.replay.certificate?.updates, []);
    assert.equal(
      scheduler.materializePendingPackedDualSpinDecoderFeedbackFrameIntent(
        high.id,
        req,
        p,
        '111111',
      ).certificate,
      null,
    );

    const late = { ...req, latestDeclaredFeedbackCompleteTick: 1 },
      q = scheduler.inspectPendingPackedDualSpinDecoderFeedbackPlan(high.id, late);
    assert.equal(q.admittedOnDeclaredModels, false);
    assert.equal(
      scheduler.resolvePendingPackedDualSpinDecoderFeedbackRecord(high.id, late, q, record.record)
        .action,
      null,
    );
    scheduler.submitTask(makeTask('new critical feedback', 'quantum', 'critical'));
    assert.equal(
      scheduler.resolvePendingPackedDualSpinDecoderFeedbackRecord(high.id, req, p, record.record)
        .action,
      null,
    );
    assert.equal(
      scheduler.materializePendingPackedDualSpinDecoderFeedbackFrameIntent(
        high.id,
        req,
        p,
        record.record,
      ).certificate,
      null,
    );
    assert.ok(scheduler.getTasks().every((t) => t.status === 'pending'));
    assert.deepEqual(scheduler.checkInvariants(), []);
  } finally {
    scheduler.shutdown();
  }
});
