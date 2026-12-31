import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyAbstractCssRepeatedFaultDecoderEnvelope,
  type AbstractCssRepeatedFaultDecoderEnvelopeRequest,
} from '../src/research/abstract-css-repeated-fault-decoder-envelope.js';
import { verifyAbstractCssRepeatedFaultDecoderEnvelope } from '../src/research/abstract-css-repeated-fault-decoder-envelope-replay.js';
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

test('perfect declared occurrence flag, not Pauli code, resolves pure-Z one-idle ambiguity exactly', () => {
  const pureZ = { ...r, conditionalPauliProbabilitiesByKind: { idle: [f(0), f(1), f(0)] } },
    flagged = { ...pureZ, heraldedFaultKinds: ['idle' as const] },
    p = certifyAbstractCssRepeatedFaultDecoderEnvelope(flagged),
    unflagged = certifyAbstractCssRepeatedFaultDecoderEnvelope(pureZ);
  assert.ok(p.certificate && unflagged.certificate);
  assert.deepEqual(unflagged.certificate.optimalLogicalFailureUpper, {
    numerator: '1',
    denominator: '2',
  });
  assert.deepEqual(p.certificate.optimalLogicalFailureUpper, { numerator: '0', denominator: '1' });
  assert.equal(p.certificate.heraldedLocationIds.length, 1);
  assert.ok(
    p.certificate.rows.every(
      (row) => row.detector.length === p.certificate.syndromeDetectorBitCount + 1,
    ),
  );
  assert.equal(
    verifyAbstractCssRepeatedFaultDecoderEnvelope(flagged, p, 10000000).status,
    'verified-declared-repeated-CSS-truncated-MAP-decoder-envelope',
  );
  const bad = structuredClone(p);
  assert.ok(bad.certificate);
  bad.certificate.heraldedLocationIds[0] = 'forged';
  assert.equal(
    verifyAbstractCssRepeatedFaultDecoderEnvelope(flagged, bad, 10000000).status,
    'proof-mismatch',
  );
  assert.throws(
    () =>
      certifyAbstractCssRepeatedFaultDecoderEnvelope({
        ...flagged,
        heraldedFaultLocationIds: ['unknown'],
      }),
    /heralded occurrence location/,
  );
});
