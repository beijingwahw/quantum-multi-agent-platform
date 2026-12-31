import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type PackedDualSpinRepeatedFaultArtifactRequest } from '../src/core/qpu/packed-dual-spin-repeated-fault-artifact.js';
import { type PackedDualSpinPosteriorFeedbackArtifactRequest } from '../src/core/qpu/packed-dual-spin-posterior-feedback-artifact.js';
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

test('actual highest-ready declared posterior feedback plan withholds stale and late records', () => {
  const zero = { numerator: 0, denominator: 1 },
    half = { numerator: 1, denominator: 2 },
    noise = { faultProbabilityByKind: { prep: zero, gate: zero, idle: zero, measurement: zero } };
  const req: PackedDualSpinPosteriorFeedbackArtifactRequest = {
    repeated: r,
    scenarioTable: {
      common: {
        maxRationalBits: 4096,
        maximumDecoderWork: 10000000,
        maximumDetectorCosetEntries: 10000,
      },
      scenarios: [
        { id: 'first', noise },
        { id: 'second', noise },
      ],
      maximumIndependentDecoderWorkPerScenario: 10000000,
      maximumAggregateDeclaredDecoderWork: 100000000,
      maximumDetectorRecords: 64,
    },
    declaredPrior: [
      { scenarioId: 'first', probability: half },
      { scenarioId: 'second', probability: half },
    ],
    detectorRecords: ['000000'],
    maximumObservations: 4,
    maximumPolicyWork: 1000000,
    maximumDeclaredRelaxedPosteriorFailure: zero,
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
    const high = scheduler.submitTask(makeTask('posterior-high', 'quantum', 'critical')),
      low = scheduler.submitTask(makeTask('posterior-low', 'quantum', 'low'));
    assert.throws(
      () => scheduler.inspectPendingPackedDualSpinPosteriorFeedbackPlan(low.id, req),
      /below the current highest/,
    );
    const p = scheduler.inspectPendingPackedDualSpinPosteriorFeedbackPlan(high.id, req);
    assert.equal(p.admittedOnDeclaredModels, true);
    assert.equal(
      scheduler.resolvePendingPackedDualSpinPosteriorFeedbackRecord(high.id, req, p, '000000')
        .status,
      'verified-known-policy-record',
    );
    const late = { ...req, latestDeclaredFeedbackCompleteTick: 1 },
      q = scheduler.inspectPendingPackedDualSpinPosteriorFeedbackPlan(high.id, late);
    assert.equal(
      scheduler.resolvePendingPackedDualSpinPosteriorFeedbackRecord(high.id, late, q, '000000')
        .action,
      null,
    );
    scheduler.submitTask(makeTask('new critical posterior', 'quantum', 'critical'));
    assert.equal(
      scheduler.resolvePendingPackedDualSpinPosteriorFeedbackRecord(high.id, req, p, '000000')
        .action,
      null,
    );
    assert.ok(scheduler.getTasks().every((t) => t.status === 'pending'));
    assert.deepEqual(scheduler.checkInvariants(), []);
  } finally {
    scheduler.shutdown();
  }
});
