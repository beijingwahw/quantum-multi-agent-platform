import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PackedDualSpinRepeatedFaultArtifactRequest } from '../src/core/qpu/packed-dual-spin-repeated-fault-artifact.js';
import type { PackedDualSpinDecoderEnvelopeArtifactRequest } from '../src/core/qpu/packed-dual-spin-decoder-envelope-artifact.js';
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

test('live highest-ready decoder plan withholds unresolved model tail and rejects stale risk-cap snapshot', () => {
  const scheduler = new QuantumScheduler({
    scheduling: { autoSchedule: false, maxConcurrentTasks: 1 },
  });
  const noisy = { numerator: 1, denominator: 100 },
    request: PackedDualSpinDecoderEnvelopeArtifactRequest = {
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
  try {
    const high = scheduler.submitTask(makeTask('spin-decoder-high', 'quantum', 'critical')),
      low = scheduler.submitTask(makeTask('spin-decoder-low', 'quantum', 'low'));
    assert.throws(
      () => scheduler.inspectPendingPackedDualSpinDecoderEnvelopePlan(low.id, request),
      /below the current highest/,
    );
    const p = scheduler.inspectPendingPackedDualSpinDecoderEnvelopePlan(high.id, request);
    assert.ok(p.replay.certificate);
    assert.equal(p.declaredModelRiskCapCertified, true);
    assert.equal(
      scheduler.revalidatePendingPackedDualSpinDecoderEnvelopePlan(high.id, request, p).status,
      'revalidated-current-pending-packed-dual-spin-declared-decoder-envelope-plan',
    );
    const edge = {
        ...request,
        maximumDeclaredOptimalLogicalFailure: p.replay.certificate.risk.lower,
      },
      q = scheduler.inspectPendingPackedDualSpinDecoderEnvelopePlan(high.id, edge);
    assert.equal(q.replay.certificate?.risk.classification, 'declared-model-risk-cap-undecided');
    assert.equal(q.declaredModelRiskCapCertified, false);
    assert.equal(
      scheduler.revalidatePendingPackedDualSpinDecoderEnvelopePlan(high.id, edge, q).status,
      'pending-packed-dual-spin-decoder-plan-revalidation-withheld',
    );
    scheduler.submitTask(makeTask('new critical', 'quantum', 'critical'));
    assert.equal(
      scheduler.revalidatePendingPackedDualSpinDecoderEnvelopePlan(high.id, request, p).status,
      'pending-packed-dual-spin-decoder-plan-revalidation-withheld',
    );
    assert.ok(scheduler.getTasks().every((t) => t.status === 'pending'));
    assert.deepEqual(scheduler.checkInvariants(), []);
  } finally {
    scheduler.shutdown();
  }
});
