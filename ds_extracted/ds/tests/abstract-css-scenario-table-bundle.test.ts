import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type AbstractCssRepeatedFaultDecoderEnvelopeRequest } from '../src/research/abstract-css-repeated-fault-decoder-envelope.js';
import { optimizeAbstractCssRobustScenarioDecoder } from '../src/research/abstract-css-robust-scenario-decoder.js';
import {
  compileAbstractCssScenarioTableBundle,
  type AbstractCssScenarioTableBundleRequest,
} from '../src/research/abstract-css-scenario-table-bundle.js';
import { verifyAbstractCssScenarioTableBundle } from '../src/research/abstract-css-scenario-table-bundle-replay.js';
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

test('authenticated declared scenario tables remain available independently of exponential policy work withholding', () => {
  const { faultProbabilityByKind, ...common } = r;
  const request: AbstractCssScenarioTableBundleRequest = {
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
  const p = compileAbstractCssScenarioTableBundle(request);
  assert.ok(p.certificate);
  assert.equal(p.certificate.policyOptimumEstablished, false);
  assert.equal(p.certificate.records.length, 2);
  assert.equal(
    verifyAbstractCssScenarioTableBundle(request, p).status,
    'verified-declared-CSS-scenario-table-bundle',
  );
  assert.equal(
    optimizeAbstractCssRobustScenarioDecoder({ ...request, maximumPolicyWork: 1 }).certificate,
    null,
  );
  const bad = structuredClone(p);
  bad.certificate.records[0]!.cosets.push('forged');
  assert.equal(verifyAbstractCssScenarioTableBundle(request, bad).status, 'proof-mismatch');
});
