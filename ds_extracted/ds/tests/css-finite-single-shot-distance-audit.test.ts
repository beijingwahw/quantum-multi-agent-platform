import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditCssFiniteSingleShotDistance } from '../src/research/css-finite-single-shot-distance-audit.js';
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
const distance = { maxWeight: 3, maxCombinationsPerDirection: 10000, maxHalfRecords: 10000 };
test('passing finite binary decoder structure does not erase distance-one limiting sector', () => {
  const p = auditCssFiniteSingleShotDistance({ structure, distance, maxDistanceProofNodes: 1000 });
  assert.equal(p.status, 'verified-finite-distance-scale');
  assert.equal(p.certificate?.distance.exactDistance, 1);
  assert.equal(p.certificate?.finiteDistanceConfinementScale, 0);
  assert.equal(p.certificate?.positiveScale, false);
});
