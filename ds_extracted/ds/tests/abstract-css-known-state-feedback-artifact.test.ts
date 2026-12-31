import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type AbstractCssRepeatedFaultDecoderEnvelopeRequest } from '../src/research/abstract-css-repeated-fault-decoder-envelope.js';
import { compileAbstractCssKnownStateFeedbackArtifact } from '../src/research/abstract-css-known-state-feedback-artifact.js';
import {
  verifyAbstractCssKnownStateFeedbackArtifact,
  resolveVerifiedCssKnownStateFeedbackRecord,
} from '../src/research/abstract-css-known-state-feedback-artifact-replay.js';
const round = {
  dataIds: ['a', 'b', 'c'],
  checks: [
    { id: 'z0', basis: 'Z' as const, dataIds: ['a', 'b'] },
    { id: 'z1', basis: 'Z' as const, dataIds: ['b', 'c'] },
  ],
  gateOrder: [
    { id: 'za', checkId: 'z0', dataId: 'a' },
    { id: 'zb0', checkId: 'z0', dataId: 'b' },
    { id: 'zb1', checkId: 'z1', dataId: 'b' },
    { id: 'zc', checkId: 'z1', dataId: 'c' },
  ],
  maximumWork: 10000,
};
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
const r: AbstractCssRepeatedFaultDecoderEnvelopeRequest = {
  census: {
    rounds: [round, round],
    idleLocations: [{ id: 'idle-a', roundIndex: 1, beforeGateIndex: 0, dataId: 'a' }],
    maximumIndependentOrderWorkPerRound: 10000,
    maximumAggregateOrderWork: 40000,
    maximumFaultWeight: 1,
    maximumFaultCombinations: 10000,
    maximumFaultWork: 1000000,
  },
  maximumIndependentCensusWork: 10000000,
  faultProbabilityByKind: {
    prep: f(0),
    gate: f(0),
    idle: f(1, 2),
    measurement: f(0),
  },
  maxRationalBits: 1024,
  maximumDecoderWork: 1000000,
  maximumDetectorCosetEntries: 1000,
};

test('known-state portable feedback admits declared target only, and rejects a different logical target or late lookup', () => {
  const request = {
    knownState: {
      decoder: {
        ...r,
        conditionalPauliProbabilitiesByKind: { idle: [f(0), f(1), f(0)] },
      },
      maximumIndependentDecoderWork: 10000000,
      knownLogicalStateGenerators: [{ x: '000', z: '100' }],
      maximumStateWork: 100000,
    },
    maximumDeclaredKnownStateFailure: f(0),
    lookup: {
      maximumDagNodes: 100,
      maximumDagWork: 10000,
      maximumEncodedBytes: 10000,
      completeRecordAvailableTick: 10,
      bitTestTicks: 2,
      terminalServiceTicks: 1,
      latestLookupCompleteTick: 100,
    },
  };
  const p = compileAbstractCssKnownStateFeedbackArtifact(request);
  assert.ok(p.certificate);
  assert.equal(p.certificate.admission.admittedForDeclaredKnownStateOnly, true);
  assert.deepEqual(p.certificate.admission.unknownLogicalUpper, {
    numerator: '1',
    denominator: '2',
  });
  assert.equal(p.certificate.generalUnknownLogicalStateAdmissionEstablished, false);
  assert.equal(
    verifyAbstractCssKnownStateFeedbackArtifact(request, p).status,
    'verified-declared-known-state-feedback-artifact',
  );
  const entry = p.certificate.lookupRequest.bytecode.policy.entries[0]!;
  assert.equal(
    resolveVerifiedCssKnownStateFeedbackRecord(request, p, entry.record).action,
    entry.action,
  );
  const other = {
      ...request,
      knownState: {
        ...request.knownState,
        knownLogicalStateGenerators: [{ x: '111', z: '000' }],
      },
    },
    q = compileAbstractCssKnownStateFeedbackArtifact(other);
  assert.equal(q.certificate?.admission.classification, 'declared-known-state-risk-cap-excluded');
  assert.equal(resolveVerifiedCssKnownStateFeedbackRecord(other, q, entry.record).action, null);
  assert.equal(verifyAbstractCssKnownStateFeedbackArtifact(other, p).status, 'proof-mismatch');
  const late = {
      ...request,
      lookup: { ...request.lookup, latestLookupCompleteTick: 10 },
    },
    l = compileAbstractCssKnownStateFeedbackArtifact(late);
  assert.equal(l.certificate?.admission.declaredDeadlineMet, false);
  assert.equal(resolveVerifiedCssKnownStateFeedbackRecord(late, l, entry.record).action, null);
  const tampered = structuredClone(p);
  Object.defineProperty(tampered.certificate.lookupRequest.bytecode.policy.entries[0]!, 'action', {
    value: '111:111',
  });
  assert.equal(
    verifyAbstractCssKnownStateFeedbackArtifact(request, tampered).status,
    'proof-mismatch',
  );
});
