import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluatePurifiedGibbsRenyiCrossingThreshold } from '../src/research/purified-gibbs-renyi-crossing-threshold.js';
test('fixed total crossing strength exhibits low-order divergence and bounded half-Renyi threshold', () => {
  const p = evaluatePurifiedGibbsRenyiCrossingThreshold({
    betaTimesTotalCrossingStrength: 1,
    pairCounts: [1, 10, 1000, 1000000],
    orders: [0.25, 0.5, 1, 2, 'infinity'],
  });
  const rows = p.certificate.rows;
  assert.ok(rows[3]!.values[0]!.entropyNats > 100 * rows[0]!.values[0]!.entropyNats);
  assert.ok(rows.every((x) => x.halfRenyiNats <= 1 + 1e-12));
  assert.ok(Math.abs(rows[3]!.halfRenyiNats - 1) < 1e-6);
  assert.ok(p.certificate.lowOrderStrengthOnlyBoundInvalidInGeneral);
});
test('small product Schmidt spectrum directly verifies Renyi formulas and zero-temperature-parameter boundary', () => {
  for (const N of [1, 2, 3, 5])
    for (const h of [0, 0.1, 1, 4]) {
      const p = evaluatePurifiedGibbsRenyiCrossingThreshold({
        betaTimesTotalCrossingStrength: h,
        pairCounts: [N],
        orders: [0.25, 0.5, 0.9, 1, 1.00001, 2, 'infinity'],
      });
      const row = p.certificate.rows[0]!,
        q = row.smallSchmidtSquared,
        weights = Array.from({ length: 2 ** N }, (_, i) => {
          let j = 0;
          while (i) {
            j += i & 1;
            i >>= 1;
          }
          return q ** j * (1 - q) ** (N - j);
        });
      for (const x of row.values) {
        const a = x.order,
          actual =
            a === 'infinity'
              ? -Math.log(Math.max(...weights))
              : a === 1
                ? -weights.reduce((z, w) => z + (w === 0 ? 0 : w * Math.log(w)), 0)
                : Math.log(weights.reduce((z, w) => z + w ** a, 0)) / (1 - a);
        assert.ok(Math.abs(x.entropyNats - actual) < 1e-8);
      }
    }
});
import { verifyPurifiedGibbsRenyiCrossingThreshold } from '../src/research/purified-gibbs-renyi-crossing-threshold-replay.js';
test('independent small full spectrum and large binary entropy replay agree across fixed-strength families', () => {
  for (const h of [0, 0.001, 1, 5, 100]) {
    const r = {
      betaTimesTotalCrossingStrength: h,
      pairCounts: [1, 3, 10, 100, 10000, 1000000],
      orders: [0.25, 0.5, 0.9, 1, 1.00001, 2, 'infinity' as const],
    };
    const p = evaluatePurifiedGibbsRenyiCrossingThreshold(r);
    assert.equal(
      verifyPurifiedGibbsRenyiCrossingThreshold(r, p).status,
      'verified-purified-Gibbs-renyi-threshold-numerically',
    );
  }
});
