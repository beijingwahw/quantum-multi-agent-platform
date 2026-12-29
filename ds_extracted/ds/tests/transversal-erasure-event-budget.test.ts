import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyTransversalErasureEventBudget } from '../src/research/transversal-erasure-event-budget.js';
const frac = (numerator: number, denominator: number) => ({ numerator, denominator });
const model = {
  contextId: 'toy',
  maxRationalBits: 512,
  pairs: Array.from({ length: 4 }, (_, site) => ({
    site,
    controlLoss: frac(1, 200),
    targetLoss: frac(1, 200),
  })),
};
test('exact 81-history postgate model improves count-only failure bound with proven two-block losses', () => {
  const got = certifyTransversalErasureEventBudget(model);
  assert.equal(got.enumeratedHistories, 81);
  assert.equal(got.provenHistories, 21);
  assert.equal(got.unverifiedHistories, 60);
  // Independent integer reference multinomial enumeration over four slots.
  let failure = 0n,
    two = 0n;
  for (let n = 0; n < 81; n++) {
    let a = 0,
      b = 0,
      count = 1n;
    for (let i = 0, v = n; i < 4; i++, v = Math.floor(v / 3)) {
      const digit = v % 3;
      if (digit === 0) count *= 198n;
      if (digit === 1) a++;
      if (digit === 2) b++;
    }
    if (a > 1 || b > 1) failure += count;
    if (a + b >= 2) two += count;
  }
  const denominator = 200n ** 4n;
  const val = (p: { numerator: string; denominator: string }) =>
    (BigInt(p.numerator) * denominator) / BigInt(p.denominator);
  assert.equal(val(got.conditionalLogicalFailureUpperBound), failure);
  assert.equal(val(got.countOnlyAtLeastTwoFaultBound), two);
  assert.ok(failure < two);
  assert.equal(got.deviceThresholdClaimed, false);
});
test('exclusive gate categories cannot exceed unit probability or repeat pair identity', () => {
  assert.throws(
    () =>
      certifyTransversalErasureEventBudget({
        ...model,
        pairs: model.pairs.map((p) => ({ ...p, controlLoss: frac(1, 1) })),
      }),
    /probability/,
  );
  assert.throws(
    () =>
      certifyTransversalErasureEventBudget({
        ...model,
        pairs: model.pairs.map((p) => ({ ...p, site: 0 })),
      }),
    /duplicate/,
  );
});
