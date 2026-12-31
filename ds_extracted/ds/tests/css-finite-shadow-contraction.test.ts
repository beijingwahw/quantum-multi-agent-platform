import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCssFiniteShadowContraction } from '../src/research/css-finite-shadow-contraction.js';
const r = {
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
};
test('complete finite shadow table independently verifies decoder contraction and exposes failed zero cap', () => {
  const p = certifyCssFiniteShadowContraction(r);
  assert.equal(p.status, 'verified-finite-shadow-contraction');
  assert.equal(p.certificate?.decoderRows, 4);
  assert.equal(p.certificate?.contraction.certificate?.minGammaNumerator, '2');
  const zero = certifyCssFiniteShadowContraction({
    ...r,
    shadow: { ...r.shadow, maximumDataCloseness: 0 },
  });
  assert.equal(zero.status, 'verified-finite-shadow-violation');
  assert.equal(zero.certificate?.contraction.certificate?.zeroFaultContraction, false);
});
