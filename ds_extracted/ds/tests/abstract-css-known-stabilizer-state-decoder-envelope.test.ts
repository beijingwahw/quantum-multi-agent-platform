import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type AbstractCssRepeatedFaultDecoderEnvelopeRequest } from '../src/research/abstract-css-repeated-fault-decoder-envelope.js';
import { certifyAbstractCssKnownStabilizerStateDecoderEnvelope } from '../src/research/abstract-css-known-stabilizer-state-decoder-envelope.js';
import { verifyAbstractCssKnownStabilizerStateDecoderEnvelope } from '../src/research/abstract-css-known-stabilizer-state-decoder-envelope-replay.js';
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

test('declared known logical zero preserves pure-Z fault state although unknown logical MAP fails 1/2', () => {
  const decoder = {
    ...r,
    conditionalPauliProbabilitiesByKind: { idle: [f(0), f(1), f(0)] },
  };
  const request = {
      decoder,
      maximumIndependentDecoderWork: 10000000,
      knownLogicalStateGenerators: [{ x: '000', z: '100' }],
      maximumStateWork: 100000,
    },
    p = certifyAbstractCssKnownStabilizerStateDecoderEnvelope(request);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.knownStateFailureUpper, {
    numerator: '0',
    denominator: '1',
  });
  assert.deepEqual(p.certificate.unknownLogicalFailureUpper, {
    numerator: '1',
    denominator: '2',
  });
  assert.equal(p.certificate.generalLogicalStatePreservationEstablished, false);
  assert.equal(
    verifyAbstractCssKnownStabilizerStateDecoderEnvelope(request, p).status,
    'verified-declared-CSS-known-stabilizer-state-decoder-envelope',
  );
  const plus = {
      ...request,
      knownLogicalStateGenerators: [{ x: '111', z: '000' }],
    },
    q = certifyAbstractCssKnownStabilizerStateDecoderEnvelope(plus);
  assert.deepEqual(q.certificate?.knownStateFailureUpper, {
    numerator: '1',
    denominator: '2',
  });
  assert.equal(
    verifyAbstractCssKnownStabilizerStateDecoderEnvelope(plus, q).status,
    'verified-declared-CSS-known-stabilizer-state-decoder-envelope',
  );
  assert.throws(
    () =>
      certifyAbstractCssKnownStabilizerStateDecoderEnvelope({
        ...request,
        knownLogicalStateGenerators: [{ x: '100', z: '000' }],
      }),
    /commuting stabilizer extension/,
  );
});
