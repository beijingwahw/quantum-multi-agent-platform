import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type AbstractCssRepeatedFaultDecoderEnvelopeRequest } from '../src/research/abstract-css-repeated-fault-decoder-envelope.js';
import { type AbstractCssRobustScenarioDecoderRequest } from '../src/research/abstract-css-robust-scenario-decoder.js';
import { certifyAbstractCssDetectorScenarioIdentifiability } from '../src/research/abstract-css-detector-scenario-identifiability.js';
import { verifyAbstractCssDetectorScenarioIdentifiability } from '../src/research/abstract-css-detector-scenario-identifiability-replay.js';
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

test('one observed idle-location syndrome cannot identify scenario perfectly: equal-prior Bayes error 1/6', () => {
  const { faultProbabilityByKind, ...common } = r;
  const robust: AbstractCssRobustScenarioDecoderRequest = {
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
    maximumPolicyWork: 10000,
  };
  const req = { robust, firstScenarioPrior: f(1, 2) },
    p = certifyAbstractCssDetectorScenarioIdentifiability(req);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.optimalDetectorScenarioGuessErrorLower, {
    numerator: '1',
    denominator: '6',
  });
  assert.deepEqual(p.certificate.optimalDetectorScenarioGuessErrorUpper, {
    numerator: '1',
    denominator: '6',
  });
  assert.equal(
    verifyAbstractCssDetectorScenarioIdentifiability(req, p).status,
    'verified-declared-CSS-detector-scenario-identifiability-envelope',
  );
  const identical = {
      ...req,
      robust: {
        ...robust,
        scenarios: [robust.scenarios[0]!, { ...robust.scenarios[0]!, id: 'same-but-hidden' }],
      },
    },
    q = certifyAbstractCssDetectorScenarioIdentifiability(identical);
  assert.deepEqual(q.certificate?.optimalDetectorScenarioGuessErrorUpper, {
    numerator: '1',
    denominator: '2',
  });
  const bad = structuredClone(p);
  bad.certificate.optimalDetectorScenarioGuessErrorLower.numerator = '0';
  assert.equal(verifyAbstractCssDetectorScenarioIdentifiability(req, bad).status, 'proof-mismatch');
});
