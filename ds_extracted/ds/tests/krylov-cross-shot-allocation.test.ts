import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allocateKrylovCrossShotWidths } from '../src/research/krylov-cross-shot-allocation.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
const r = {
  components: [
    { id: 'x', halfWidth: f(1) },
    { id: 'y', halfWidth: f(1, 2) },
  ],
  failureProbability: f(1, 2),
  maxTotalShots: 100,
  maxMarginalComparisons: 1000,
  maxRationalBits: 256,
};
test('exact diminishing marginal allocation minimizes shots at prescribed unequal widths', () => {
  const e = allocateKrylovCrossShotWidths(r);
  assert.equal(e.status, 'minimum-total-shots-for-declared-bound');
  assert.equal(e.allocation?.totalShots, '18');
  assert.deepEqual(
    e.allocation?.components.map((c) => c.shots),
    ['6', '12'],
  );
  assert.deepEqual(e.allocation?.unionFailureUpper, f(1, 2));
  assert.equal(
    allocateKrylovCrossShotWidths({ ...r, maxTotalShots: 17 }).status,
    'total-shot-cap-exhausted',
  );
  assert.equal(
    allocateKrylovCrossShotWidths({ ...r, maxTotalShots: 2 }).status,
    'mandatory-baseline-exceeds-cap',
  );
  assert.equal(
    allocateKrylovCrossShotWidths({ ...r, maxMarginalComparisons: 1 }).status,
    'marginal-work-exhausted',
  );
});
test('small integer brute allocations independently confirm the minimal shot total and tie handling', () => {
  for (const widths of [
    [1, 1],
    [1, 2],
    [2, 3],
    [1, 3],
  ]) {
    // halfWidth=1/w; marginal weights=w².
    const weights = widths.map((w) => w * w);
    const e = allocateKrylovCrossShotWidths({
      ...r,
      components: widths.map((w, i) => ({ id: String(i), halfWidth: f(1, w) })),
      failureProbability: f(1, 3),
      maxTotalShots: 100,
    });
    assert.equal(e.status, 'minimum-total-shots-for-declared-bound');
    let minimum = Infinity;
    for (let x = 1; x <= 100; x++)
      for (let y = 1; y <= 100; y++)
        if (3 * (weights[0]! * y + weights[1]! * x) <= x * y) minimum = Math.min(minimum, x + y);
    assert.equal(Number(e.allocation?.totalShots), minimum);
  }
});
