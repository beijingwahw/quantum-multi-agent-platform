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

test('asymmetric declared pair marginals and perfect occurrence flags retain matrix orientation and logical cosets', () => {
  const base: AbstractCssRepeatedFaultDecoderEnvelopeRequest = {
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
    faultProbabilityByKind: { ...r.faultProbabilityByKind, idle: f(0) },
    conditionalPauliProbabilitiesByKind: { idle: [f(0), f(1), f(0)] },
  };
  const baseline = certifyAbstractCssRepeatedFaultDecoderEnvelope(base);
  assert.ok(baseline.certificate?.census.certificate);
  const loc = baseline.certificate.census.certificate.locations,
    a = loc.find((x) => x.kind === 'idle' && x.qubits[0] === 'a')?.id,
    b = loc.find((x) => x.kind === 'idle' && x.qubits[0] === 'b')?.id;
  assert.ok(a && b);
  const request = {
      ...base,
      perLocationOverrides: [
        { locationId: a, probability: f(1, 5) },
        { locationId: b, probability: f(2, 5) },
      ],
    },
    matrix = Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => f(0)));
  matrix[0]![0] = f(3, 5);
  matrix[0]![2] = f(1, 5);
  matrix[2]![2] = f(1, 5);
  const p = certifyAbstractCssRepeatedFaultDecoderEnvelope({
    ...request,
    correlatedLocationPairs: [{ firstLocationId: a, secondLocationId: b, probabilities: matrix }],
  });
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.optimalLogicalFailureUpper, { numerator: '1', denominator: '5' });
  const transposed = matrix.map((_, i) => matrix.map((row) => row[i]!)),
    q = {
      ...request,
      correlatedLocationPairs: [
        { firstLocationId: b, secondLocationId: a, probabilities: transposed },
      ],
      heraldedFaultKinds: ['idle' as const],
    },
    proof = certifyAbstractCssRepeatedFaultDecoderEnvelope(q);
  assert.equal(proof.certificate?.heraldedLocationIds.length, 2);
  assert.deepEqual(proof.certificate?.optimalLogicalFailureUpper, {
    numerator: '0',
    denominator: '1',
  });
  assert.equal(
    verifyAbstractCssRepeatedFaultDecoderEnvelope(q, proof, 10000000).status,
    'verified-declared-repeated-CSS-truncated-MAP-decoder-envelope',
  );
  assert.throws(
    () =>
      certifyAbstractCssRepeatedFaultDecoderEnvelope({
        ...request,
        correlatedLocationPairs: [
          { firstLocationId: a, secondLocationId: b, probabilities: matrix },
          { firstLocationId: b, secondLocationId: a, probabilities: transposed },
        ],
      }),
    /disjoint/,
  );
  assert.throws(
    () =>
      certifyAbstractCssRepeatedFaultDecoderEnvelope({
        ...request,
        correlatedLocationPairs: [
          { firstLocationId: a, secondLocationId: b, probabilities: [[f(1)]] },
        ],
      }),
    /shape/,
  );
});
