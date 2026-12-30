import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditCssFiniteBothSectorConditionalEnvelope } from '../src/research/css-finite-both-sector-conditional-envelope.js';
const rows = ['1111000', '1100110', '1010101'];
const structure = {
  shadowContraction: {
    shadow: {
      qubits: 7,
      checkRows: rows,
      dataScale: 2,
      syndromeScale: 2,
      maximumDataCloseness: 1,
      maxConnectedSubsets: 1000,
      maxGraphWork: 10000,
      maxShadowWork: 100000,
    },
    contraction: {
      stabilizerRows: rows,
      errorScale: 1,
      syndromeFaultScale: 1,
      theta: { numerator: 0, denominator: 1 },
      gamma: { numerator: 2, denominator: 1 },
      maxCensusStates: 1000,
      maxPairWork: 10000,
    },
    maxShadowReplayWork: 100000,
    maxContractionReplayWork: 100000,
  },
  confinement: { scale: 2, maxSyndromeStates: 1000, maxTransitions: 10000, maxReplayWork: 10000 },
  locality: { maxRadius: 1, maxWork: 10000 },
};
const finite = {
  xSector: {
    structure,
    distance: { maxWeight: 4, maxCombinationsPerDirection: 100000, maxHalfRecords: 10000 },
    maxDistanceProofNodes: 10000,
  },
  zSector: structure,
};
const envelope = {
  cycles: 1,
  maximumCycles: 100,
  physicalNoise: { numerator: '1', denominator: '100' },
  assertedThreshold: { numerator: '1', denominator: '50' },
  assertedC: { numerator: '1', denominator: '7' },
  assertedc: { numerator: '1', denominator: '1' },
  targetFailure: { numerator: '1', denominator: '4' },
  maxIntegerBits: 1024,
  maxPowerWork: 1000,
  externallyJustifiedTheoremAssumptions: true,
};
test('positive finite both-sector scale gates externally asserted conditional envelope without inferring a threshold', () => {
  const p = auditCssFiniteBothSectorConditionalEnvelope({ finite, envelope });
  assert.equal(p.status, 'conditional-envelope-evaluated');
  assert.deepEqual(p.certificate?.envelope?.certificate?.failureUpperAtRequestedCycles, {
    numerator: '1',
    denominator: '4',
  });
  assert.equal(p.certificate?.familyThresholdClaimAllowed, false);
  const withheld = auditCssFiniteBothSectorConditionalEnvelope({
    finite,
    envelope: { ...envelope, externallyJustifiedTheoremAssumptions: false },
  });
  assert.equal(withheld.status, 'conditional-envelope-withheld');
});
