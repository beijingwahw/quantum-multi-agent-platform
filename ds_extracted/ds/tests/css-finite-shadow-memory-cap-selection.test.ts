import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectCssFiniteShadowMemoryCap } from '../src/research/css-finite-shadow-memory-cap-selection.js';
const r = {
  shadow: {
    qubits: 3,
    checkRows: ['110', '011'],
    dataScale: 2,
    syndromeScale: 2,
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
  caps: [0, 1, 2],
  targetFailure: { numerator: '3', denominator: '50' },
  requireEveryRoundWithinTarget: true,
  maxCapEvaluations: 3,
  maxShadowReplayWork: 10000,
  maxMemoryReplayTransitions: 10000,
  maxExactCostBits: 1024,
};
test('finite complete cap menu chooses minimum expected correction weight subject to explicit quality constraint', () => {
  const p = selectCssFiniteShadowMemoryCap(r);
  assert.equal(p.status, 'selected-complete-menu');
  assert.equal(p.certificate?.selectedCap, 1);
  assert.deepEqual(
    p.certificate?.rows.map((x) => x.admitted),
    [false, true, true],
  );
  const relaxed = selectCssFiniteShadowMemoryCap({
    ...r,
    targetFailure: { numerator: '1', denominator: '10' },
  });
  assert.equal(relaxed.certificate?.selectedCap, 0);
  assert.equal(
    selectCssFiniteShadowMemoryCap({ ...r, maxCapEvaluations: 2 }).status,
    'menu-work-budget-exhausted',
  );
});

test('first-passage failure cap may reject a candidate admitted by instantaneous terminal marginal', () => {
  const request = { ...r, caps: [1], targetFailure: { numerator: '11', denominator: '200' } };
  assert.equal(selectCssFiniteShadowMemoryCap(request).status, 'selected-complete-menu');
  const p = selectCssFiniteShadowMemoryCap({ ...request, failureCriterion: 'first-passage' });
  assert.equal(p.status, 'no-cap-under-failure-target');
  assert.deepEqual(p.certificate?.rows[0]?.firstPassageFailure, {
    numerator: '3451',
    denominator: '62500',
  });
});
