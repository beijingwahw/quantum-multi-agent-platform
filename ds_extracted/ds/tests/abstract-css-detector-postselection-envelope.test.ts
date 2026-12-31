import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type AbstractCssRepeatedFaultDecoderEnvelopeRequest } from '../src/research/abstract-css-repeated-fault-decoder-envelope.js';
import {
  optimizeAbstractCssDetectorPostselectionEnvelope,
  type AbstractCssDetectorPostselectionEnvelopeRequest,
} from '../src/research/abstract-css-detector-postselection-envelope.js';
import { verifyAbstractCssDetectorPostselectionEnvelope } from '../src/research/abstract-css-detector-postselection-envelope-replay.js';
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

test('one independent idle location exact conditional postselection accepts 2/3 with 1/4 conditional failure', () => {
  const request: AbstractCssDetectorPostselectionEnvelopeRequest = {
    decoder: r,
    maximumIndependentDecoderWork: 10000000,
    maximumConditionalModelFailure: f(1, 4),
    minimumGuaranteedAcceptance: f(1, 2),
    maximumObservedDetectorRecords: 8,
    maximumSubsetWork: 10000,
  };
  const p = optimizeAbstractCssDetectorPostselectionEnvelope(request);
  assert.ok(p.certificate?.selected);
  assert.deepEqual(p.certificate.selected.guaranteedAcceptance, {
    numerator: '2',
    denominator: '3',
  });
  assert.deepEqual(p.certificate.selected.optimalConditionalModelFailureLower, {
    numerator: '1',
    denominator: '4',
  });
  assert.deepEqual(p.certificate.selected.optimalConditionalModelFailureUpper, {
    numerator: '1',
    denominator: '4',
  });
  assert.equal(p.certificate.selected.acceptedDetectorRecords.length, 1);
  assert.equal(
    verifyAbstractCssDetectorPostselectionEnvelope(request, p).status,
    'verified-declared-observed-detector-postselection-envelope',
  );
  const tooLow = optimizeAbstractCssDetectorPostselectionEnvelope({
    ...request,
    maximumConditionalModelFailure: f(1, 5),
  });
  assert.equal(tooLow.certificate?.selected, null);
  const bad = structuredClone(p);
  assert.ok(bad.certificate?.selected);
  bad.certificate.selected.guaranteedAcceptance.numerator = '3';
  assert.equal(
    verifyAbstractCssDetectorPostselectionEnvelope(request, bad).status,
    'proof-mismatch',
  );
  const loose = { ...request, maximumConditionalModelFailure: f(1, 2) },
    q = optimizeAbstractCssDetectorPostselectionEnvelope(loose);
  assert.deepEqual(q.certificate?.selected?.guaranteedAcceptance, {
    numerator: '1',
    denominator: '1',
  });
  assert.equal(
    verifyAbstractCssDetectorPostselectionEnvelope(loose, q).status,
    'verified-declared-observed-detector-postselection-envelope',
  );
});
