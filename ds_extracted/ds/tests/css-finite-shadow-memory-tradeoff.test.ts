import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareCssFiniteShadowMemoryTradeoff } from '../src/research/css-finite-shadow-memory-tradeoff.js';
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
  memory: {
    stabilizerRows: [],
    rounds: 2,
    dataFlip: { numerator: '1', denominator: '10' },
    syndromeFlip: { numerator: '0', denominator: '1' },
    maxIntegerBits: 1024,
    maxCensusStates: 100,
    maxTransitions: 10000,
  },
  maxShadowReplayWork: 10000,
  maxReferenceWork: 10000,
  maxMemoryReplayTransitions: 10000,
  maxExactCostBits: 1024,
};
test('matched exact memory quality and correction count exposes real finite tradeoff for restrictive cap', () => {
  const p = compareCssFiniteShadowMemoryTradeoff(r);
  assert.equal(p.certificate?.outcome, 'equal');
  assert.deepEqual(p.certificate?.arms[0]?.totalExpectedCorrectionWeight, {
    numerator: '27',
    denominator: '50',
  });
  const zero = compareCssFiniteShadowMemoryTradeoff({
    ...r,
    shadow: { ...r.shadow, maximumDataCloseness: 0 },
  });
  assert.equal(zero.certificate?.outcome, 'tradeoff');
  assert.deepEqual(zero.certificate?.arms[1]?.totalExpectedCorrectionWeight, {
    numerator: '0',
    denominator: '1',
  });
});
