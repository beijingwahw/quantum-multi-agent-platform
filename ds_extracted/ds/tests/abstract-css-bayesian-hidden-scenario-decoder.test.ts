import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type AbstractCssRepeatedFaultDecoderEnvelopeRequest } from '../src/research/abstract-css-repeated-fault-decoder-envelope.js';
import { type AbstractCssScenarioTableBundleRequest } from '../src/research/abstract-css-scenario-table-bundle.js';
import { certifyAbstractCssBayesianHiddenScenarioDecoder } from '../src/research/abstract-css-bayesian-hidden-scenario-decoder.js';
import { verifyAbstractCssBayesianHiddenScenarioDecoder } from '../src/research/abstract-css-bayesian-hidden-scenario-decoder-replay.js';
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

test('declared equal prior hidden scenario mixture MAP failure 1/3, oracle 1/6, information value 1/6', () => {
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
    },
    p = certifyAbstractCssBayesianHiddenScenarioDecoder(request);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.hiddenScenarioBayesianFailureLower, {
    numerator: '1',
    denominator: '3',
  });
  assert.deepEqual(p.certificate.hiddenScenarioBayesianFailureUpper, {
    numerator: '1',
    denominator: '3',
  });
  assert.deepEqual(p.certificate.scenarioAwareOracleFailureUpper, {
    numerator: '1',
    denominator: '6',
  });
  assert.deepEqual(p.certificate.scenarioInformationValueLower, {
    numerator: '1',
    denominator: '6',
  });
  assert.deepEqual(p.certificate.scenarioInformationValueUpper, {
    numerator: '1',
    denominator: '6',
  });
  assert.equal(
    verifyAbstractCssBayesianHiddenScenarioDecoder(request, p).status,
    'verified-declared-Bayesian-hidden-scenario-CSS-decoder-envelope',
  );
  const bad = structuredClone(p);
  bad.certificate.scenarioInformationValueUpper.numerator = '0';
  assert.equal(
    verifyAbstractCssBayesianHiddenScenarioDecoder(request, bad).status,
    'proof-mismatch',
  );
});
