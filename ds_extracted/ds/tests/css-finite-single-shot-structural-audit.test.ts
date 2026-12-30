import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditCssFiniteSingleShotStructure } from '../src/research/css-finite-single-shot-structural-audit.js';
const r = {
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
test('finite structural audit binds same CSS code and decoder across three distinct checks without claiming theorem', () => {
  const p = auditCssFiniteSingleShotStructure(r);
  assert.equal(p.status, 'finite-structural-checks-pass');
  assert.equal(p.certificate?.asymptoticThresholdEstablished, false);
  assert.equal(p.certificate?.circuitFaultClusterCriterionEstablished, false);
  const bad = auditCssFiniteSingleShotStructure({
    ...r,
    shadowContraction: {
      ...r.shadowContraction,
      shadow: { ...r.shadowContraction.shadow, maximumDataCloseness: 0 },
    },
  });
  assert.equal(bad.status, 'finite-structural-checks-violated');
});
