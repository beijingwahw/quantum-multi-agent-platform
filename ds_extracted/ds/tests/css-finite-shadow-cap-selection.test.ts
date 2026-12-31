import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectCssFiniteShadowClosenessCap } from '../src/research/css-finite-shadow-cap-selection.js';
const audit = {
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
test('complete finite cap menu selects the smallest passing data cap, not an assumed theorem parameter', () => {
  const p = selectCssFiniteShadowClosenessCap({ audit, caps: [2, 0, 1], maxCapEvaluations: 3 });
  assert.equal(p.status, 'selected-complete-menu');
  assert.equal(p.certificate?.selectedCap, 1);
  assert.deepEqual(
    p.certificate?.rows.map((x) => x.zeroFaultContraction),
    [false, true, true],
  );
  assert.equal(
    selectCssFiniteShadowClosenessCap({ audit, caps: [0], maxCapEvaluations: 1 }).status,
    'no-cap-passes-declared-finite-checks',
  );
  assert.equal(
    selectCssFiniteShadowClosenessCap({ audit, caps: [0, 1], maxCapEvaluations: 1 }).status,
    'menu-work-budget-exhausted',
  );
});
