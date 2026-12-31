import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PackedDualSpinRepeatedFaultArtifactRequest } from '../src/core/qpu/packed-dual-spin-repeated-fault-artifact.js';
import type { PackedDualSpinRepeatedFaultMenuRequest } from '../src/core/qpu/packed-dual-spin-repeated-fault-menu.js';
import type { PackedDualSpinDecoderMultiprogramMenuRequest } from '../src/core/qpu/packed-dual-spin-decoder-multiprogram-menu.js';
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

test('actual risk-qualified multiprogram menu shares complete live highest tier and stale snapshot guard', () => {
  const scheduler = new QuantumScheduler({
    scheduling: { autoSchedule: false, maxConcurrentTasks: 1 },
  });
  try {
    const first = scheduler.submitTask(makeTask('first-risk', 'quantum', 'critical')),
      second = scheduler.submitTask(makeTask('second-risk', 'quantum', 'critical'));
    scheduler.submitTask(makeTask('lower-risk', 'quantum', 'low'));
    const zero = { numerator: 0, denominator: 1 },
      decoder = {
        noise: {
          faultProbabilityByKind: { prep: zero, gate: zero, idle: zero, measurement: zero },
          maxRationalBits: 4096,
          maximumDecoderWork: 10000000,
          maximumDetectorCosetEntries: 10000,
        },
        maximumIndependentDecoderWork: 10000000,
        maximumDeclaredOptimalLogicalFailure: zero,
      };
    const request: PackedDualSpinDecoderMultiprogramMenuRequest = {
      tasks: [
        { id: second.id, menu, decoder },
        { id: first.id, menu, decoder },
      ],
      maximumTotalPackedDots: 30,
      maximumConcurrentJobs: 2,
      maximumAggregateDeclaredWork: 1000000000,
      maximumStates: 100,
      maximumTransitions: 1000,
      maximumIndependentChoicePopulation: 1000,
    };
    const p = scheduler.inspectPendingPackedDualSpinDecoderMultiprogramMenu(request);
    assert.equal(p.model.maximumConcurrentJobs, 1);
    assert.equal(p.replay.certificate?.ledger.selected[0]!.taskId, p.highestTierTaskIds[0]);
    assert.equal(
      scheduler.revalidatePendingPackedDualSpinDecoderMultiprogramMenu(request, p).status,
      'revalidated-current-pending-packed-dual-spin-decoder-multiprogram-menu',
    );
    assert.throws(
      () =>
        scheduler.inspectPendingPackedDualSpinDecoderMultiprogramMenu({
          ...request,
          tasks: [request.tasks[0]!],
        }),
      /complete actual highest/,
    );
    scheduler.submitTask(makeTask('new critical risk', 'quantum', 'critical'));
    assert.equal(
      scheduler.revalidatePendingPackedDualSpinDecoderMultiprogramMenu(request, p).status,
      'pending-packed-dual-spin-decoder-multiprogram-menu-revalidation-withheld',
    );
    assert.ok(scheduler.getTasks().every((t) => t.status === 'pending'));
    assert.deepEqual(scheduler.checkInvariants(), []);
  } finally {
    scheduler.shutdown();
  }
});
