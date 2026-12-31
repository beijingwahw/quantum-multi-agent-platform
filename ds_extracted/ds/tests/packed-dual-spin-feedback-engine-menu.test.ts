import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type PackedDualSpinRepeatedFaultArtifactRequest } from '../src/core/qpu/packed-dual-spin-repeated-fault-artifact.js';
import { type PackedDualSpinDecoderFeedbackArtifactRequest } from '../src/core/qpu/packed-dual-spin-decoder-feedback-artifact.js';
import { compilePackedDualSpinDecoderFeedbackArtifact } from '../src/core/qpu/packed-dual-spin-decoder-feedback-artifact.js';
import {
  selectPackedDualSpinFeedbackEngineMenu,
  type PackedDualSpinFeedbackEngineMenuRequest,
} from '../src/core/qpu/packed-dual-spin-feedback-engine-menu.js';
import { verifyPackedDualSpinFeedbackEngineMenu } from '../src/core/qpu/packed-dual-spin-feedback-engine-menu-replay.js';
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

test('two actual verified feedback tasks each meet local deadline but contend for a single declared engine', () => {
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
  const proof = compilePackedDualSpinDecoderFeedbackArtifact(feedback);
  assert.ok(proof.certificate);
  const deadline = Number(
      BigInt(proof.certificate.admission.lookupTiming.worstCaseLookupCompleteTick) + 1n,
    ),
    tight = { ...feedback, latestDeclaredFeedbackCompleteTick: deadline };
  const req: PackedDualSpinFeedbackEngineMenuRequest = {
    engines: [{ id: 'e0', availableTick: 0 }],
    tasks: [
      { id: 'first', feedback: tight, eligibleEngineIds: ['e0'] },
      { id: 'second', feedback: tight, eligibleEngineIds: ['e0'] },
    ],
    maximumConcurrentJobs: 2,
    declaredEngineDispatchOverheadTicks: 1,
    maximumAggregateDeclaredWork: 1000000000,
    maximumStates: 1000,
    maximumTransitions: 10000,
    maximumIndependentScheduleWork: 10000,
  };
  const p = selectPackedDualSpinFeedbackEngineMenu(req);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.ledger.originalAdmissionVector, [true, false]);
  assert.equal(
    verifyPackedDualSpinFeedbackEngineMenu(req, p).status,
    'independently-verified-declared-dual-spin-feedback-engine-menu',
  );
  const expanded = {
      ...req,
      engines: [...req.engines, { id: 'e1', availableTick: 0 }],
      tasks: req.tasks.map((t) => ({ ...t, eligibleEngineIds: ['e0', 'e1'] })),
    },
    q = selectPackedDualSpinFeedbackEngineMenu(expanded);
  assert.deepEqual(q.certificate?.ledger.originalAdmissionVector, [true, true]);
  assert.equal(
    verifyPackedDualSpinFeedbackEngineMenu(expanded, q).status,
    'independently-verified-declared-dual-spin-feedback-engine-menu',
  );
  const offset = Number(BigInt(proof.certificate.admission.lookupTiming.worstCaseLookupTicks) + 1n),
    staggered = {
      ...req,
      tasks: req.tasks.map((task, i) => ({ ...task, declaredTimeOriginTick: i * offset })),
    },
    staggeredPlan = selectPackedDualSpinFeedbackEngineMenu(staggered);
  assert.deepEqual(staggeredPlan.certificate?.ledger.originalAdmissionVector, [true, true]);
  assert.equal(
    verifyPackedDualSpinFeedbackEngineMenu(staggered, staggeredPlan).status,
    'independently-verified-declared-dual-spin-feedback-engine-menu',
  );
  const bad = structuredClone(p);
  bad.certificate.ledger.originalAdmissionVector[1] = true;
  assert.equal(verifyPackedDualSpinFeedbackEngineMenu(req, bad).status, 'proof-mismatch');
});
