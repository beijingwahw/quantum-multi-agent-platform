import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type AbstractCssRepeatedFaultDecoderEnvelopeRequest } from '../src/research/abstract-css-repeated-fault-decoder-envelope.js';
import { certifyAbstractCssSectorDecoderComparison } from '../src/research/abstract-css-sector-decoder-comparison.js';
import { verifyAbstractCssSectorDecoderComparison } from '../src/research/abstract-css-sector-decoder-comparison-replay.js';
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

test('declared correlated Y idle fault exposes sector information: separate marginal failure 2/5, joint zero', () => {
  const model = {
    ...r,
    faultProbabilityByKind: { ...r.faultProbabilityByKind, idle: f(2, 5) },
    conditionalPauliProbabilitiesByKind: { idle: [f(0), f(0), f(1)] },
  };
  const req = {
      decoder: model,
      maximumIndependentDecoderWork: 10000000,
      maximumComparisonWork: 100000,
    },
    p = certifyAbstractCssSectorDecoderComparison(req);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.separatedDetectorSectorMarginal.failureUpper, {
    numerator: '2',
    denominator: '5',
  });
  assert.deepEqual(p.certificate.fullDetectorRecordMarginal.failureUpper, {
    numerator: '0',
    denominator: '1',
  });
  assert.deepEqual(p.certificate.jointMap.failureUpper, { numerator: '0', denominator: '1' });
  assert.deepEqual(p.certificate.knownMassJointAdvantageOverSeparated, {
    numerator: '2',
    denominator: '5',
  });
  assert.equal(
    verifyAbstractCssSectorDecoderComparison(req, p).status,
    'verified-declared-CSS-sector-marginal-vs-joint-MAP-comparison',
  );
  const bad = structuredClone(p);
  bad.certificate.rows[0]!.separatedCoset = 'tampered';
  assert.equal(verifyAbstractCssSectorDecoderComparison(req, bad).status, 'proof-mismatch');
  assert.equal(
    certifyAbstractCssSectorDecoderComparison({ ...req, maximumComparisonWork: 1 }).certificate,
    null,
  );
  const sharedHerald = { ...req, decoder: { ...model, heraldedFaultKinds: ['idle' as const] } };
  const q = certifyAbstractCssSectorDecoderComparison(sharedHerald);
  assert.deepEqual(q.certificate?.separatedDetectorSectorMarginal.failureUpper, {
    numerator: '0',
    denominator: '1',
  });
  assert.equal(
    verifyAbstractCssSectorDecoderComparison(sharedHerald, q).status,
    'verified-declared-CSS-sector-marginal-vs-joint-MAP-comparison',
  );
});
