import { test } from 'node:test';
import assert from 'node:assert/strict';
import { betaQuantile, betaCdf, lgamma } from '../src/proactive-intelligence/beta-distribution.js';
test('uniform probability tail is not mistaken for absolute CDF tolerance', () => {
  for (const p of [1e-20, 1e-100, Number.MIN_VALUE]) assert.equal(betaQuantile(p, 1, 1), p);
});
test('closed form beta(2,1) extreme tail and beta(1,3) tiny x retain magnitude', () => {
  const q = betaQuantile(1e-100, 2, 1);
  assert.ok(Math.abs(q / 1e-50 - 1) < 1e-12, String(q));
  assert.ok(Math.abs(betaCdf(1e-100, 1, 3) / 3e-100 - 1) < 1e-12);
});
test('tiny positive gamma shape has finite log before overflow of gamma itself', () => {
  assert.ok(Number.isFinite(lgamma(1e-310)));
});
test('nontrivial beta tail inversion retains relative probability', () => {
  for (const p of [1e-20, 1e-100, 1e-250]) {
    const x = betaQuantile(p, 2, 3);
    const c = 6 * x * x - 8 * x * x * x + 3 * x * x * x * x;
    assert.ok(Math.abs(c / p - 1) < 1e-11, String(c / p));
  }
});

test('skewed distribution high probability can still have a tiny positive quantile', () => {
  const x = betaQuantile(0.6, 0.01, 100);
  assert.ok(x > 0 && x < 1e-24);
  assert.ok(Math.abs(betaCdf(x, 0.01, 100) - 0.6) < 1e-12);
});
