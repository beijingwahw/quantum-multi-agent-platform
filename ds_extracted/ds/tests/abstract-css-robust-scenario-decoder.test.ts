import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type AbstractCssRepeatedFaultDecoderEnvelopeRequest } from '../src/research/abstract-css-repeated-fault-decoder-envelope.js';
import {
  optimizeAbstractCssRobustScenarioDecoder,
  type AbstractCssRobustScenarioDecoderRequest,
} from '../src/research/abstract-css-robust-scenario-decoder.js';
import { verifyAbstractCssRobustScenarioDecoder } from '../src/research/abstract-css-robust-scenario-decoder-replay.js';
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

test('one shared deterministic detector policy is not the scenario-aware oracle: worst failure 2/3 vs 1/3', () => {
  const { faultProbabilityByKind, ...common } = r;
  const request: AbstractCssRobustScenarioDecoderRequest = {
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
  const p = optimizeAbstractCssRobustScenarioDecoder(request);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.optimalDeterministicWorstCaseFailureLower, {
    numerator: '2',
    denominator: '3',
  });
  assert.deepEqual(p.certificate.optimalDeterministicWorstCaseFailureUpper, {
    numerator: '2',
    denominator: '3',
  });
  assert.deepEqual(p.certificate.scenarioAwareTruncatedWorstCaseSuccess, {
    numerator: '2',
    denominator: '3',
  });
  assert.equal(
    verifyAbstractCssRobustScenarioDecoder(request, p).status,
    'verified-declared-fixed-detector-policy-robust-scenario-envelope',
  );
  const bad = structuredClone(p);
  bad.certificate.selected.policy[0]!.coset = 'tampered';
  assert.equal(verifyAbstractCssRobustScenarioDecoder(request, bad).status, 'proof-mismatch');
  assert.equal(
    optimizeAbstractCssRobustScenarioDecoder({ ...request, maximumPolicyWork: 1 }).certificate,
    null,
  );
  // Structural TypeScript assignment alone does not validate JavaScript
  // callers: a noise object cannot override the common circuit via spread.
  const malformed = {
    ...request,
    scenarios: request.scenarios.map((s, i) =>
      i === 0
        ? {
            ...s,
            noise: { ...s.noise, census: { ...request.common.census, maximumFaultWeight: 2 } },
          }
        : s,
    ),
  };
  assert.throws(
    () => optimizeAbstractCssRobustScenarioDecoder(malformed),
    /Invalid robust decoder/,
  );
  assert.equal(verifyAbstractCssRobustScenarioDecoder(malformed, p).status, 'proof-mismatch');
});
