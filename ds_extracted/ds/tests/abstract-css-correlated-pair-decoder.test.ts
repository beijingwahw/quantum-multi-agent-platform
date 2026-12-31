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

test('same declared pure-Z single-site marginals: independent errors fail 1/2, perfectly correlated stabilizer pair fails zero', () => {
  const request: AbstractCssRepeatedFaultDecoderEnvelopeRequest = {
    ...r,
    census: {
      ...r.census,
      rounds: [round],
      idleLocations: [
        { id: 'idle-a', roundIndex: 0, beforeGateIndex: 0, dataId: 'a' },
        { id: 'idle-b', roundIndex: 0, beforeGateIndex: 0, dataId: 'b' },
      ],
      maximumFaultWeight: 2,
    },
    conditionalPauliProbabilitiesByKind: { idle: [f(0), f(1), f(0)] },
  };
  const independent = certifyAbstractCssRepeatedFaultDecoderEnvelope(request);
  assert.ok(independent.certificate?.census.certificate);
  const loc = independent.certificate.census.certificate.locations,
    a = loc.find((x) => x.kind === 'idle' && x.qubits[0] === 'a')?.id,
    b = loc.find((x) => x.kind === 'idle' && x.qubits[0] === 'b')?.id;
  assert.ok(a && b);
  assert.deepEqual(independent.certificate.optimalLogicalFailureUpper, {
    numerator: '1',
    denominator: '2',
  });
  const probabilities = Array.from({ length: 4 }, (_, i) =>
    Array.from({ length: 4 }, (_, j) => (i === j && (i === 0 || i === 2) ? f(1, 2) : f(0))),
  );
  const correlated = {
      ...request,
      correlatedLocationPairs: [{ firstLocationId: a, secondLocationId: b, probabilities }],
    },
    p = certifyAbstractCssRepeatedFaultDecoderEnvelope(correlated);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.optimalLogicalFailureLower, { numerator: '0', denominator: '1' });
  assert.deepEqual(p.certificate.optimalLogicalFailureUpper, { numerator: '0', denominator: '1' });
  assert.equal(
    verifyAbstractCssRepeatedFaultDecoderEnvelope(correlated, p, 10000000).status,
    'verified-declared-repeated-CSS-truncated-MAP-decoder-envelope',
  );
  const truncated = { ...correlated, census: { ...correlated.census, maximumFaultWeight: 1 } },
    q = certifyAbstractCssRepeatedFaultDecoderEnvelope(truncated);
  assert.deepEqual(q.certificate?.unexaminedTailMass, { numerator: '1', denominator: '2' });
  assert.equal(
    verifyAbstractCssRepeatedFaultDecoderEnvelope(truncated, q, 10000000).status,
    'verified-declared-repeated-CSS-truncated-MAP-decoder-envelope',
  );
  const malformed = structuredClone(correlated);
  malformed.correlatedLocationPairs[0]!.probabilities[0]![0] = f(1);
  assert.throws(() => certifyAbstractCssRepeatedFaultDecoderEnvelope(malformed), /marginal/);
  const bad = structuredClone(p);
  assert.ok(bad.certificate);
  bad.certificate.declaredCorrelatedLocationPairs[0]!.probabilities[0]![0]!.numerator = '0';
  assert.equal(
    verifyAbstractCssRepeatedFaultDecoderEnvelope(correlated, bad, 10000000).status,
    'proof-mismatch',
  );
});
