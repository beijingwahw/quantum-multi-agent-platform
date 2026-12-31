import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  oneHotRetentionRate,
  NoiseAwareBackendSelector,
  noiseAwarePrior,
  betaAdvantageProbability,
  type SelectionRule,
} from '../src/core/qpu/noise-aware-backend-selector.js';
test('tiny readout probability accumulates over a large safe block instead of rounding away', () => {
  const q = oneHotRetentionRate(1, 2 ** 52, 2 ** -55);
  assert.ok(Math.abs(q - Math.exp(-0.125)) < 1e-14, String(q));
});
test('unknown decision rules do not silently execute LCB under a false label', () => {
  const s = new NoiseAwareBackendSelector([{ name: 'a' }]);
  assert.throws(() => s.selectNext(undefined, 'invented' as SelectionRule), /rule/);
});
test('unsafe posterior pseudo-counts are refused rather than rounded or stalled', () => {
  assert.throws(() => noiseAwarePrior(1, 2, 0, Number.MAX_SAFE_INTEGER), /strength/);
  assert.throws(() => betaAdvantageProbability(2 ** 53, 1, 1, 1), /shape|budget/);
});
test('bounded posterior counts fail atomically and compare large distributions stably', () => {
  const arm = new NoiseAwareBackendSelector([
    { name: 'a', flipProb: 0, problemShape: { m: 1, n: 2 }, priorStrength: 99998 },
  ]);
  assert.throws(() => arm.record('a', true), /budget/);
  assert.equal(arm.posteriorOf('a').trials, 0);
  assert.equal(betaAdvantageProbability(50000, 50000, 50000, 50000), 0.5);
  const p = betaAdvantageProbability(50001, 49999, 50000, 50000);
  assert.ok(p > 0.5 && p < 0.51);
  const complement = betaAdvantageProbability(50000, 50000, 50001, 49999);
  assert.ok(Math.abs(p + complement - 1) < 1e-10);
  assert.equal(betaAdvantageProbability(99999, 1, 1, 99999), 1);
});
