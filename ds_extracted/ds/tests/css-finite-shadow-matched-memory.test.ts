import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareCssFiniteShadowMatchedMemory } from '../src/research/css-finite-shadow-matched-memory.js';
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
};
test('same finite memory reference and shadow decoder agree for correctable repetition single-site cap', () => {
  const p = compareCssFiniteShadowMatchedMemory(r);
  assert.equal(p.status, 'compared-exact-finite');
  assert.deepEqual(
    p.certificate?.rounds.map((x) => x.interpretation),
    ['equal', 'equal'],
  );
  const zero = compareCssFiniteShadowMatchedMemory({
    ...r,
    shadow: { ...r.shadow, maximumDataCloseness: 0 },
  });
  assert.equal(zero.status, 'compared-exact-finite');
  assert.deepEqual(
    zero.certificate?.rounds.map((x) => x.interpretation),
    ['equal', 'shadow-higher'],
  );
  assert.equal(
    compareCssFiniteShadowMatchedMemory({ ...r, maxReferenceWork: 1 }).status,
    'hamming-reference-work-exhausted',
  );
});
