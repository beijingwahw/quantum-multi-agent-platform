import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type AbstractCssRepeatedFaultDecoderEnvelopeRequest } from '../src/research/abstract-css-repeated-fault-decoder-envelope.js';
import { type AbstractCssScenarioTableBundleRequest } from '../src/research/abstract-css-scenario-table-bundle.js';
import { certifyAbstractCssDeclaredScenarioPosteriorEnvelope } from '../src/research/abstract-css-declared-scenario-posterior-envelope.js';
import { verifyAbstractCssDeclaredScenarioPosteriorEnvelope } from '../src/research/abstract-css-declared-scenario-posterior-envelope-replay.js';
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

test('two declared zero detector observations change exact equal prior to 9/10 versus 1/10', () => {
  const { faultProbabilityByKind, ...common } = r;
  const scenarioTable: AbstractCssScenarioTableBundleRequest = {
    common,
    scenarios: [
      {
        id: 'no-fault',
        noise: { faultProbabilityByKind: { ...faultProbabilityByKind, idle: f(0) } },
      },
      {
        id: 'one-idle-fault',
        noise: { faultProbabilityByKind: { ...faultProbabilityByKind, idle: f(1) } },
      },
    ],
    maximumIndependentDecoderWorkPerScenario: 10000000,
    maximumAggregateDeclaredDecoderWork: 100000000,
    maximumDetectorRecords: 8,
  };
  const request = {
      scenarioTable,
      declaredPrior: [
        { scenarioId: 'no-fault', probability: f(1, 2) },
        { scenarioId: 'one-idle-fault', probability: f(1, 2) },
      ],
      detectorRecords: ['000000', '000000'],
      maximumObservations: 4,
    },
    p = certifyAbstractCssDeclaredScenarioPosteriorEnvelope(request);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.rows[0]!.posteriorLower, { numerator: '9', denominator: '10' });
  assert.deepEqual(p.certificate.rows[0]!.posteriorUpper, { numerator: '9', denominator: '10' });
  assert.deepEqual(p.certificate.rows[1]!.posteriorLower, { numerator: '1', denominator: '10' });
  assert.equal(
    verifyAbstractCssDeclaredScenarioPosteriorEnvelope(request, p).status,
    'verified-declared-CSS-scenario-posterior-envelope',
  );
  const impossible = { ...request, detectorRecords: ['111111'] };
  assert.equal(certifyAbstractCssDeclaredScenarioPosteriorEnvelope(impossible).certificate, null);
  const bad = structuredClone(p);
  bad.certificate.rows[0]!.posteriorUpper.numerator = '1';
  assert.equal(
    verifyAbstractCssDeclaredScenarioPosteriorEnvelope(request, bad).status,
    'proof-mismatch',
  );
});
