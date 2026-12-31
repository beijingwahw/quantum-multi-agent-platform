import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type AbstractCssRepeatedFaultDecoderEnvelopeRequest } from '../src/research/abstract-css-repeated-fault-decoder-envelope.js';
import {
  compileAbstractCssDecoderLookupControllerArtifact,
  type AbstractCssDecoderLookupControllerArtifactRequest,
} from '../src/research/abstract-css-decoder-lookup-controller-artifact.js';
import {
  verifyAbstractCssDecoderLookupControllerArtifact,
  resolveVerifiedCssDecoderLookupControllerRecord,
} from '../src/research/abstract-css-decoder-lookup-controller-artifact-replay.js';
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
  faultProbabilityByKind: { prep: f(0), gate: f(0), idle: f(1, 2), measurement: f(0) },
  maxRationalBits: 1024,
  maximumDecoderWork: 1000000,
  maximumDetectorCosetEntries: 1000,
};

test('verified declared CSS MAP lookup program exact byte storage and worst-case declared feedback deadline', () => {
  const req: AbstractCssDecoderLookupControllerArtifactRequest = {
    decoder: r,
    maximumIndependentDecoderWork: 10000000,
    maximumDagNodes: 100,
    maximumDagWork: 10000,
    maximumEncodedBytes: 10000,
    completeRecordAvailableTick: 10,
    bitTestTicks: 2,
    terminalServiceTicks: 1,
    latestLookupCompleteTick: 100,
  };
  const p = compileAbstractCssDecoderLookupControllerArtifact(req);
  assert.ok(p.certificate);
  assert.equal(p.certificate.timing.declaredDeadlineMet, true);
  assert.equal(
    verifyAbstractCssDecoderLookupControllerArtifact(req, p).status,
    'verified-declared-CSS-decoder-lookup-controller-artifact',
  );
  const record = p.certificate.bytecodeRequest.policy.entries[0]!;
  assert.equal(
    resolveVerifiedCssDecoderLookupControllerRecord(req, p, record.record).action,
    record.action,
  );
  const late = { ...req, latestLookupCompleteTick: 10 },
    q = compileAbstractCssDecoderLookupControllerArtifact(late);
  assert.equal(q.certificate?.timing.declaredDeadlineMet, false);
  assert.equal(
    resolveVerifiedCssDecoderLookupControllerRecord(late, q, record.record).status,
    'declared-worst-case-lookup-deadline-withheld',
  );
  const bad = structuredClone(p);
  bad.certificate.timing.worstCaseLookupTicks = '0';
  assert.equal(verifyAbstractCssDecoderLookupControllerArtifact(req, bad).status, 'proof-mismatch');
});
