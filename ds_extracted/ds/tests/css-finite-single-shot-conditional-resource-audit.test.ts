import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditCssFiniteSingleShotConditionalResources } from '../src/research/css-finite-single-shot-conditional-resource-audit.js';
const structure = {
  shadowContraction: {
    shadow: {
      qubits: 3,
      checkRows: ['110', '011'],
      dataScale: 2,
      syndromeScale: 2,
      maximumDataCloseness: 1,
      maxConnectedSubsets: 100,
      maxGraphWork: 1000,
      maxShadowWork: 10000,
    },
    contraction: {
      stabilizerRows: [],
      errorScale: 1,
      syndromeFaultScale: 1,
      theta: { numerator: 0, denominator: 1 },
      gamma: { numerator: 2, denominator: 1 },
      maxCensusStates: 100,
      maxPairWork: 1000,
    },
    maxShadowReplayWork: 10000,
    maxContractionReplayWork: 10000,
  },
  confinement: { scale: 2, maxSyndromeStates: 100, maxTransitions: 1000, maxReplayWork: 1000 },
  locality: { maxRadius: 1, maxWork: 1000 },
};
const finite = {
  structure,
  distance: { maxWeight: 3, maxCombinationsPerDirection: 10000, maxHalfRecords: 10000 },
  maxDistanceProofNodes: 1000,
};
const envelope = {
  cycles: 2,
  maximumCycles: 100,
  physicalNoise: { numerator: '1', denominator: '100' },
  assertedThreshold: { numerator: '1', denominator: '50' },
  assertedC: { numerator: '1', denominator: '4' },
  assertedc: { numerator: '1', denominator: '1' },
  targetFailure: { numerator: '1', denominator: '4' },
  maxIntegerBits: 1024,
  maxPowerWork: 1000,
  externallyJustifiedTheoremAssumptions: true,
};
test('distance-one complete CSS code cannot be promoted by favorable asserted noise and theorem constants', () => {
  const p = auditCssFiniteSingleShotConditionalResources({ finite, envelope });
  assert.equal(p.status, 'finite-structure-or-scale-not-admitted');
  assert.equal(p.certificate?.envelope, null);
});
