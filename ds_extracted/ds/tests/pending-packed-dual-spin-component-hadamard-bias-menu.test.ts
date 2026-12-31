import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type PackedDualSpinRepeatedFaultArtifactRequest } from '../src/core/qpu/packed-dual-spin-repeated-fault-artifact.js';
import { type PackedDualSpinComponentHadamardBiasMenuRequest } from '../src/core/qpu/packed-dual-spin-component-hadamard-bias-menu.js';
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

test('actual highest ready task component H declared bias menu revalidates selected risk minimum and stale snapshot', () => {
  const zero = { numerator: 0, denominator: 1 },
    one = { numerator: 1, denominator: 1 },
    small = { numerator: 1, denominator: 100 };
  const req: PackedDualSpinComponentHadamardBiasMenuRequest = {
    original: r,
    noise: {
      faultProbabilityByKind: { prep: zero, gate: zero, idle: small, measurement: zero },
      conditionalPauliProbabilitiesByKind: { idle: [zero, one, zero] },
      maxRationalBits: 4096,
      maximumDecoderWork: 10000000,
      maximumDetectorCosetEntries: 10000,
    },
    maximumDeclaredOptimalLogicalFailure: one,
    maximumIndependentDecoderWork: 10000000,
    maximumIndependentOrderWork: 100000,
    maximumIndependentSymplecticWork: 100000,
    maximumAggregateDeclaredWork: 1000000000,
    candidates: [
      { id: 'identity', flippedDataIds: [] },
      { id: 'component', flippedDataIds: ['a', 'b'] },
    ],
  };
  const scheduler = new QuantumScheduler({
    scheduling: { autoSchedule: false, maxConcurrentTasks: 1 },
  });
  try {
    const high = scheduler.submitTask(makeTask('bias-high', 'quantum', 'critical')),
      low = scheduler.submitTask(makeTask('bias-low', 'quantum', 'low'));
    assert.throws(
      () => scheduler.inspectPendingPackedDualSpinComponentHadamardBiasMenu(low.id, req),
      /below the current highest/,
    );
    const p = scheduler.inspectPendingPackedDualSpinComponentHadamardBiasMenu(high.id, req);
    assert.equal(p.replay.certificate?.selectedId, 'identity');
    const proof = scheduler.revalidatePendingPackedDualSpinComponentHadamardBiasMenu(
      high.id,
      req,
      p,
    );
    assert.equal(
      proof.status,
      'revalidated-current-pending-packed-dual-spin-component-Hadamard-bias-menu',
    );
    assert.equal(proof.certificate?.declaredModelRiskMinimumAmongAllCandidatesEstablished, true);
    scheduler.submitTask(makeTask('new critical bias', 'quantum', 'critical'));
    assert.equal(
      scheduler.revalidatePendingPackedDualSpinComponentHadamardBiasMenu(high.id, req, p).status,
      'pending-packed-dual-spin-component-Hadamard-bias-menu-revalidation-withheld',
    );
    assert.ok(scheduler.getTasks().every((t) => t.status === 'pending'));
    assert.deepEqual(scheduler.checkInvariants(), []);
  } finally {
    scheduler.shutdown();
  }
});
