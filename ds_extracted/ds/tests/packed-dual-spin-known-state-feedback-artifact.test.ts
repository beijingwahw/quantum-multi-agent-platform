import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type PackedDualSpinRepeatedFaultArtifactRequest } from '../src/core/qpu/packed-dual-spin-repeated-fault-artifact.js';
import {
  compilePackedDualSpinKnownStateFeedbackArtifact,
  type PackedDualSpinKnownStateFeedbackArtifactRequest,
} from '../src/core/qpu/packed-dual-spin-known-state-feedback-artifact.js';
import {
  verifyPackedDualSpinKnownStateFeedbackArtifact,
  resolveVerifiedPackedDualSpinKnownStateFeedbackRecord,
} from '../src/core/qpu/packed-dual-spin-known-state-feedback-artifact-replay.js';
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
test('original timed dual-spin known-state feedback admits only the declared target and independently derived deadline', () => {
  const zero = { numerator: 0, denominator: 1 },
    one = { numerator: 1, denominator: 1 },
    small = { numerator: 1, denominator: 100 };
  const req: PackedDualSpinKnownStateFeedbackArtifactRequest = {
    repeated: r,
    noise: {
      faultProbabilityByKind: {
        prep: zero,
        gate: zero,
        idle: small,
        measurement: zero,
      },
      conditionalPauliProbabilitiesByKind: { idle: [one, zero, zero] },
      maxRationalBits: 4096,
      maximumDecoderWork: 10000000,
      maximumDetectorCosetEntries: 10000,
    },
    maximumIndependentDecoderWork: 10000000,
    maximumStateWork: 10000000,
    knownLogicalStateGenerators: [{ x: '100', z: '000' }],
    maximumDeclaredKnownStateFailure: one,
    lookup: {
      maximumDagNodes: 1000,
      maximumDagWork: 100000,
      maximumEncodedBytes: 10000,
      bitTestTicks: 1,
      terminalServiceTicks: 1,
    },
    declaredTerminalDetectorReadyDelayTicks: 2,
    latestDeclaredFeedbackCompleteTick: 1000,
  };
  const p = compilePackedDualSpinKnownStateFeedbackArtifact(req);
  assert.ok(p.certificate);
  assert.equal(p.certificate.admission.admittedForDeclaredKnownStateOnly, true);
  const a = p.certificate.admission.knownStateUpper,
    b = p.certificate.admission.unknownLogicalLower;
  assert.ok(
    BigInt(a.numerator) * BigInt(b.denominator) < BigInt(b.numerator) * BigInt(a.denominator),
  );
  assert.equal(p.certificate.generalUnknownLogicalStateAdmissionEstablished, false);
  assert.equal(
    Number(p.certificate.recordAvailableTick),
    Number(p.certificate.totalRepeatedCycleTicks) + 2,
  );
  assert.equal(
    verifyPackedDualSpinKnownStateFeedbackArtifact(req, p).status,
    'verified-declared-dual-spin-known-state-feedback-artifact',
  );
  const record = p.certificate.knownFeedback.certificate!.lookupRequest.bytecode.policy.entries[0]!;
  assert.equal(
    resolveVerifiedPackedDualSpinKnownStateFeedbackRecord(req, p, record.record).action,
    record.action,
  );
  const late = {
      ...req,
      latestDeclaredFeedbackCompleteTick: Number(p.certificate.recordAvailableTick),
    },
    q = compilePackedDualSpinKnownStateFeedbackArtifact(late);
  assert.equal(q.certificate?.admission.declaredDeadlineMet, false);
  assert.equal(
    resolveVerifiedPackedDualSpinKnownStateFeedbackRecord(late, q, record.record).action,
    null,
  );
  assert.equal(
    verifyPackedDualSpinKnownStateFeedbackArtifact(
      { ...req, declaredTerminalDetectorReadyDelayTicks: 3 },
      p,
    ).status,
    'proof-mismatch',
  );
});
