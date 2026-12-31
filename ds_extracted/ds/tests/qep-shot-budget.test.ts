import { test } from 'node:test';
import assert from 'node:assert/strict';
import { optimizeQepShotBudget } from '../src/research/qep-shot-budget.js';
const base = {
  parameterCount: 4,
  probeHalfWidth: { numerator: 1, denominator: 2 },
  gradientTolerance: { numerator: 1, denominator: 2 },
  confidenceFailure: { numerator: 1, denominator: 20 },
  outputGain: { numerator: 1, denominator: 1 },
  plusShotCost: 1,
  minusShotCost: 1,
  maxShotsPerEndpoint: 1000,
  rounds: 3,
};
const v = (x: { numerator: string; denominator: string }) =>
  Number(x.numerator) / Number(x.denominator);
test('balanced endpoint confidence is joint across all commuting features and charges rounds per copy', () => {
  const a = optimizeQepShotBudget(base);
  assert.equal(a.status, 'certified-minimum-weighted-cost');
  if (a.status === 'certified-minimum-weighted-cost') {
    assert.ok(Math.abs(a.plusShots - a.minusShots) <= 1);
    assert.ok(v(a.dyadicFailureUpper) <= 0.05);
    assert.equal(a.totalMeasuredCopies, a.plusShots + a.minusShots);
    assert.equal(a.interactionApplications, 3 * a.totalMeasuredCopies);
    assert.ok(8 * Math.exp(-v(a.hoeffdingExponentLowerTest)) <= 0.05);
  }
  const b = optimizeQepShotBudget({ ...base, plusShotCost: 10 });
  if (b.status === 'certified-minimum-weighted-cost') assert.ok(b.plusShots < b.minusShots);
  else assert.fail('expected feasible');
  assert.equal(
    optimizeQepShotBudget({ ...base, maxShotsPerEndpoint: 10 }).status,
    'certificate-infeasible-under-shot-cap',
  );
});
test('128 exhaustive small endpoint allocations reproduce exact declared optimum', () => {
  let s = 145;
  const draw = (n: number) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return (s >>> 16) % n;
  };
  for (let trial = 0; trial < 128; trial++) {
    const parameterCount = 1 + draw(8),
      l = 1 + draw(4),
      eps = 1 + draw(3),
      gain = 1 + draw(2),
      pc = 1 + draw(5),
      mc = 1 + draw(5),
      cap = 1 + draw(20);
    const a = optimizeQepShotBudget({
      ...base,
      parameterCount,
      probeHalfWidth: { numerator: l, denominator: 1 },
      gradientTolerance: { numerator: eps, denominator: 1 },
      outputGain: { numerator: gain, denominator: 1 },
      plusShotCost: pc,
      minusShotCost: mc,
      maxShotsPerEndpoint: cap,
    });
    let best = Infinity;
    const k = Math.ceil(Math.log2((2 * parameterCount) / 0.05));
    for (let n = 1; n <= cap; n++)
      for (let m = 1; m <= cap; m++)
        if (20 * l * l * eps * eps * n * m >= 7 * k * gain * gain * (n + m))
          best = Math.min(best, pc * n + mc * m);
    if (!Number.isFinite(best)) assert.equal(a.status, 'certificate-infeasible-under-shot-cap');
    else {
      assert.equal(a.status, 'certified-minimum-weighted-cost');
      if (a.status === 'certified-minimum-weighted-cost')
        assert.equal(a.weightedShotCost, String(best));
    }
  }
});
test('64 joint features use one common pair of shot pools, and unequal cost favors cheaper endpoint', () => {
  const r = {
    ...base,
    parameterCount: 64,
    probeHalfWidth: { numerator: 1, denominator: 4 },
    gradientTolerance: { numerator: 1, denominator: 20 },
    confidenceFailure: { numerator: 1, denominator: 100 },
    rounds: 1,
    maxShotsPerEndpoint: 100000,
  };
  const a = optimizeQepShotBudget(r),
    b = optimizeQepShotBudget({ ...r, plusShotCost: 4 });
  assert.equal(a.status, 'certified-minimum-weighted-cost');
  assert.equal(b.status, 'certified-minimum-weighted-cost');
  if (
    a.status === 'certified-minimum-weighted-cost' &&
    b.status === 'certified-minimum-weighted-cost'
  ) {
    assert.equal(a.plusShots, 62720);
    assert.equal(a.minusShots, 62720);
    assert.equal(b.plusShots, 47040);
    assert.equal(b.minusShots, 94080);
    assert.deepEqual(a.dyadicFailureUpper, { numerator: '1', denominator: '128' });
    assert.ok(Number(b.weightedShotCost) < 4 * a.plusShots + a.minusShots);
  }
});
