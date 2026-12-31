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

test('seeded exact MAP truncation intervals are nested when expanding declared fault weight', () => {
  let seed = 43291;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };
  for (let j = 0; j < 12; j++) {
    const pa = f(1 + (rand() % 4), 5),
      pb = f(1 + (rand() % 4), 5);
    const common = {
      ...r,
      census: {
        ...r.census,
        rounds: [round],
        idleLocations: [
          { id: 'idle-a', roundIndex: 0, beforeGateIndex: 0, dataId: 'a' },
          { id: 'idle-b', roundIndex: 0, beforeGateIndex: 0, dataId: 'b' },
        ],
      },
      faultProbabilityByKind: { prep: f(0), gate: f(0), idle: f(0), measurement: f(0) },
    };
    // Exact original stable location IDs are obtained from the public census,
    // never from an assumed location enumeration order.
    const baseline = certifyAbstractCssRepeatedFaultDecoderEnvelope({
      ...common,
      perLocationOverrides: [],
    });
    assert.ok(baseline.certificate?.census.certificate);
    const idA = baseline.certificate.census.certificate.locations.find(
        (x) => x.kind === 'idle' && x.qubits[0] === 'a',
      )?.id,
      idB = baseline.certificate.census.certificate.locations.find(
        (x) => x.kind === 'idle' && x.qubits[0] === 'b',
      )?.id;
    assert.ok(idA && idB);
    const overrides = [
        { locationId: idA, probability: pa },
        { locationId: idB, probability: pb },
      ],
      loRequest = { ...common, perLocationOverrides: overrides },
      hiRequest = { ...loRequest, census: { ...loRequest.census, maximumFaultWeight: 2 } };
    const lo = certifyAbstractCssRepeatedFaultDecoderEnvelope(loRequest),
      hi = certifyAbstractCssRepeatedFaultDecoderEnvelope(hiRequest);
    assert.ok(lo.certificate && hi.certificate);
    const cmp = (
      x: { numerator: string; denominator: string },
      y: { numerator: string; denominator: string },
    ) => BigInt(x.numerator) * BigInt(y.denominator) - BigInt(y.numerator) * BigInt(x.denominator);
    assert.equal(hi.certificate.unexaminedTailMass.numerator, '0');
    assert.equal(
      cmp(hi.certificate.optimalLogicalFailureUpper, hi.certificate.optimalLogicalFailureLower),
      0n,
    );
    assert.ok(
      cmp(lo.certificate.optimalLogicalFailureLower, hi.certificate.optimalLogicalFailureLower) <=
        0n,
    );
    assert.ok(
      cmp(lo.certificate.optimalLogicalFailureUpper, hi.certificate.optimalLogicalFailureUpper) >=
        0n,
    );
    assert.equal(
      cmp(lo.certificate.unexaminedTailMass, {
        numerator: String(pa.numerator * pb.numerator),
        denominator: String(pa.denominator * pb.denominator),
      }),
      0n,
    );
    assert.equal(
      verifyAbstractCssRepeatedFaultDecoderEnvelope(loRequest, lo, 10000000).status,
      'verified-declared-repeated-CSS-truncated-MAP-decoder-envelope',
    );
    assert.equal(
      verifyAbstractCssRepeatedFaultDecoderEnvelope(hiRequest, hi, 10000000).status,
      'verified-declared-repeated-CSS-truncated-MAP-decoder-envelope',
    );
  }
});
