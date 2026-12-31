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

test('declared pure X versus pure Z conditional idle alternatives produce exact distinct MAP risk', () => {
  const pureX = { ...r, conditionalPauliProbabilitiesByKind: { idle: [f(1), f(0), f(0)] } },
    pureZ = { ...r, conditionalPauliProbabilitiesByKind: { idle: [f(0), f(1), f(0)] } };
  const x = certifyAbstractCssRepeatedFaultDecoderEnvelope(pureX),
    z = certifyAbstractCssRepeatedFaultDecoderEnvelope(pureZ);
  assert.ok(x.certificate && z.certificate);
  assert.deepEqual(x.certificate.optimalLogicalFailureUpper, { numerator: '0', denominator: '1' });
  assert.deepEqual(z.certificate.optimalLogicalFailureLower, { numerator: '1', denominator: '2' });
  assert.deepEqual(z.certificate.optimalLogicalFailureUpper, { numerator: '1', denominator: '2' });
  assert.equal(
    verifyAbstractCssRepeatedFaultDecoderEnvelope(pureX, x, 10000000).status,
    'verified-declared-repeated-CSS-truncated-MAP-decoder-envelope',
  );
  assert.equal(
    verifyAbstractCssRepeatedFaultDecoderEnvelope(pureZ, z, 10000000).status,
    'verified-declared-repeated-CSS-truncated-MAP-decoder-envelope',
  );
  const idle = z.certificate.census.certificate?.locations.find((l) => l.kind === 'idle')?.id;
  assert.ok(idle);
  const override = {
      ...pureX,
      perLocationConditionalPauliProbabilities: [
        { locationId: idle, probabilities: [f(0), f(1), f(0)] },
      ],
    },
    p = certifyAbstractCssRepeatedFaultDecoderEnvelope(override);
  assert.deepEqual(p.certificate?.optimalLogicalFailureUpper, { numerator: '1', denominator: '2' });
  assert.equal(
    verifyAbstractCssRepeatedFaultDecoderEnvelope(override, p, 10000000).status,
    'verified-declared-repeated-CSS-truncated-MAP-decoder-envelope',
  );
  assert.throws(
    () =>
      certifyAbstractCssRepeatedFaultDecoderEnvelope({
        ...pureX,
        conditionalPauliProbabilitiesByKind: { idle: [f(1), f(1), f(0)] },
      }),
    /normalize/,
  );
  const bad = structuredClone(x);
  assert.ok(bad.certificate);
  bad.certificate.declaredConditionalPauliProbabilities[0]!.probabilities[0]!.numerator = '0';
  assert.equal(
    verifyAbstractCssRepeatedFaultDecoderEnvelope(pureX, bad, 10000000).status,
    'proof-mismatch',
  );
});
