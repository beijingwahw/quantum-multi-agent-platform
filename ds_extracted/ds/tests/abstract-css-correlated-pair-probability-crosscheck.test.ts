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

test('exact correlated-pair sparse probability replacements match direct replay across fixed rational marginals', () => {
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
  for (let theta = 0; theta <= 5; theta++) {
    const probabilities = Array.from({ length: 4 }, (_, i) =>
      Array.from({ length: 4 }, (_, j) =>
        [0, 2].includes(i) && [0, 2].includes(j) ? f(i === j ? theta : 5 - theta, 10) : f(0),
      ),
    );
    const q: AbstractCssRepeatedFaultDecoderEnvelopeRequest = {
        ...request,
        correlatedLocationPairs: [{ firstLocationId: a, secondLocationId: b, probabilities }],
      },
      p = certifyAbstractCssRepeatedFaultDecoderEnvelope(q);
    assert.ok(p.certificate);
    const actual = p.certificate.optimalLogicalFailureUpper,
      expected = Math.min(theta, 5 - theta);
    assert.equal(BigInt(actual.numerator) * 5n, BigInt(actual.denominator) * BigInt(expected));
    assert.equal(
      verifyAbstractCssRepeatedFaultDecoderEnvelope(q, p, 10000000).status,
      'verified-declared-repeated-CSS-truncated-MAP-decoder-envelope',
    );
  }
});
