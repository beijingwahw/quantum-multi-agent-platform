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
test('one declared idle location with probability one-half gives exact repeated CSS MAP logical failure one-third', () => {
  const p = certifyAbstractCssRepeatedFaultDecoderEnvelope(r);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.enumeratedMass, { numerator: '1', denominator: '1' });
  assert.deepEqual(p.certificate.unexaminedTailMass, { numerator: '0', denominator: '1' });
  assert.deepEqual(p.certificate.faultCountProbabilityMass, [
    { numerator: '1', denominator: '2' },
    { numerator: '1', denominator: '2' },
  ]);
  assert.deepEqual(p.certificate.optimalLogicalFailureLower, { numerator: '1', denominator: '3' });
  assert.deepEqual(p.certificate.optimalLogicalFailureUpper, { numerator: '1', denominator: '3' });
  assert.equal(
    verifyAbstractCssRepeatedFaultDecoderEnvelope(r, p, 10000000).status,
    'verified-declared-repeated-CSS-truncated-MAP-decoder-envelope',
  );
  const bad = structuredClone(p);
  bad.certificate.optimalLogicalFailureUpper.numerator = '0';
  assert.equal(
    verifyAbstractCssRepeatedFaultDecoderEnvelope(r, bad, 10000000).status,
    'proof-mismatch',
  );
  const badWeight = structuredClone(p);
  assert.ok(badWeight.certificate);
  badWeight.certificate.faultCountProbabilityMass[0]!.numerator = '0';
  assert.equal(
    verifyAbstractCssRepeatedFaultDecoderEnvelope(r, badWeight, 10000000).status,
    'proof-mismatch',
  );
  const noisy = {
      ...r,
      faultProbabilityByKind: {
        prep: f(1, 100),
        gate: f(1, 100),
        idle: f(1, 100),
        measurement: f(1, 100),
      },
    },
    q = certifyAbstractCssRepeatedFaultDecoderEnvelope(noisy);
  assert.ok(BigInt(q.certificate!.unexaminedTailMass.numerator) > 0n);
  assert.equal(
    verifyAbstractCssRepeatedFaultDecoderEnvelope(noisy, q, 10000000).status,
    'verified-declared-repeated-CSS-truncated-MAP-decoder-envelope',
  );
});
