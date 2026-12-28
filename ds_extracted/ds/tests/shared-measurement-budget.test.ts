import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planSharedMeasurementBudget } from '../src/research/shared-measurement-budget.js';
import type {
  SharedMeasurementBudgetRequest,
  MeasurementRecipeForecast,
} from '../src/research/shared-measurement-budget.js';

function recipe(
  id: string,
  mode: 'direct' | 'cut',
  bias: number,
  variance: number,
  cap = 4,
): MeasurementRecipeForecast {
  return {
    id,
    mode,
    biasNumerator: bias,
    streams: [
      {
        id: 'score',
        fragmentTicks: mode === 'direct' ? [1] : [1, 1],
        varianceNumerator: variance,
        maxAttempts: cap,
      },
    ],
  };
}
function request(): SharedMeasurementBudgetRequest {
  return {
    targetDigest: 'a'.repeat(64),
    forecastId: 'frozen-preprobe-1',
    origin: 'frozen-forecast',
    scoreScale: 10,
    timeBudgetTicks: 6,
    groups: [
      { id: 'zz', recipes: [recipe('d', 'direct', 4, 4), recipe('c', 'cut', 0, 1)] },
      { id: 'x', recipes: [recipe('d', 'direct', 0, 4), recipe('c', 'cut', 4, 1)] },
    ],
    fixedRecipeIds: ['d', 'd'],
  };
}
test('mixed direct/cut recipe is compared with the best homogeneous and independently fixed plan on the same occupancy budget', () => {
  const r = planSharedMeasurementBudget(request());
  assert.deepEqual(r.best?.recipeIds, ['c', 'd']);
  assert.ok(r.best.modeledRmse < r.homogeneous!.modeledRmse);
  assert.deepEqual(r.fixed?.recipeIds, ['d', 'd']);
  assert.equal(r.best.physicalExecutions, r.best.occupiedTicks);
  assert.equal(
    r.best.allocations.reduce((sum, a) => sum + a.attemptTicks * a.attempts, 0),
    r.best.occupiedTicks,
  );
  assert.equal(r.plansEnumerated, 4);
  assert.equal(r.assumption, 'independent-complete-attempts-and-streams');
});
test('signed bias is summed before squaring; zero variance does not require consuming unused occupancy', () => {
  const base = request();
  const r = planSharedMeasurementBudget({
    ...base,
    groups: [
      { id: 'zz', recipes: [recipe('d', 'direct', 3, 0)] },
      { id: 'x', recipes: [recipe('d', 'direct', -3, 0)] },
    ],
  });
  assert.equal(r.best?.exactMse.numerator, '0');
  assert.equal(r.best?.occupiedTicks, 2);
  assert.equal(r.best?.physicalExecutions, 2);
});
test('count caps, unequal fragment durations, infeasible budget, and bounded work are enforced', () => {
  const base = request();
  const group = {
    id: 'zz',
    recipes: [
      {
        ...recipe('c', 'cut', 0, 9, 2),
        streams: [{ id: 'score', fragmentTicks: [3, 2], varianceNumerator: 9, maxAttempts: 2 }],
      },
    ],
  };
  const req = { ...base, groups: [group], fixedRecipeIds: ['c'], timeBudgetTicks: 13 };
  const r = planSharedMeasurementBudget(req);
  assert.equal(r.best?.occupiedTicks, 10);
  assert.equal(r.best?.allocations[0]?.attempts, 2);
  assert.equal(r.best?.physicalExecutions, 4);
  assert.deepEqual(r.best?.exactMse, { numerator: '9', denominator: '200' });
  assert.equal(planSharedMeasurementBudget({ ...req, timeBudgetTicks: 4 }).best, null);
  assert.throws(
    () => planSharedMeasurementBudget({ ...base, maxWork: 1 }),
    /work budget exhausted/,
  );
  assert.throws(
    () => planSharedMeasurementBudget({ ...req, fixedRecipeIds: ['unknown'] }),
    /Fixed recipe/,
  );
  assert.throws(
    () =>
      planSharedMeasurementBudget({
        ...req,
        groups: [
          {
            ...group,
            recipes: [
              {
                ...group.recipes[0]!,
                streams: [{ ...group.recipes[0]!.streams[0]!, fragmentTicks: [3] }],
              },
            ],
          },
        ],
      }),
    /complete-attempt/,
  );
});
type Fraction = { p: bigint; q: bigint };
function add(a: Fraction, b: Fraction): Fraction {
  return { p: a.p * b.q + b.p * a.q, q: a.q * b.q };
}
function less(a: Fraction, b: Fraction): boolean {
  return a.p * b.q < b.p * a.q;
}
function exhaustive(r: SharedMeasurementBudgetRequest, homogeneous: boolean): Fraction | null {
  let best: Fraction | null = null;
  function score(rs: MeasurementRecipeForecast[]) {
    if (homogeneous && !rs.every((r) => r.mode === rs[0]!.mode)) return;
    const bias = rs.reduce((sum, r) => sum + BigInt(r.biasNumerator), 0n);
    const streams = rs.flatMap((r) => r.streams);
    function walk(i: number, used: number, f: Fraction) {
      if (i === streams.length) {
        if (best === null || less(f, best)) best = f;
        return;
      }
      const s = streams[i]!,
        ticks = s.fragmentTicks.reduce((a, b) => a + b, 0);
      for (let n = 1; n <= s.maxAttempts && used + n * ticks <= r.timeBudgetTicks; n++)
        walk(i + 1, used + n * ticks, add(f, { p: BigInt(s.varianceNumerator), q: BigInt(n) }));
    }
    walk(0, 0, { p: bias * bias, q: 1n });
  }
  function walk(rs: MeasurementRecipeForecast[]) {
    if (rs.length === r.groups.length) score(rs);
    else for (const recipe of r.groups[rs.length]!.recipes) walk([...rs, recipe]);
  }
  walk([]);
  const result = best as Fraction | null;
  return result === null ? null : { p: result.p, q: result.q * BigInt(r.scoreScale) ** 2n };
}
test('exact DP agrees with an independent exhaustive rational oracle across 40 seeded small menus', () => {
  let seed = 298;
  const draw = (n: number) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed % n;
  };
  for (let i = 0; i < 40; i++) {
    const base = request(),
      r = {
        ...base,
        timeBudgetTicks: 2 + draw(11),
        groups: base.groups.map((g) => ({
          ...g,
          recipes: g.recipes.map((recipe) => ({
            ...recipe,
            biasNumerator: draw(9) - 4,
            streams: recipe.streams.map((s) => ({
              ...s,
              maxAttempts: 1 + draw(4),
              varianceNumerator: draw(15),
            })),
          })),
        })),
      };
    if (i % 3 === 0) {
      const recipe = r.groups[0]!.recipes[0]!;
      recipe.streams.push({
        id: 'second-score',
        fragmentTicks: [2],
        varianceNumerator: draw(9),
        maxAttempts: 1 + draw(3),
      });
    }
    const report = planSharedMeasurementBudget(r);
    for (const [plan, homogeneous] of [
      [report.best, false],
      [report.homogeneous, true],
    ] as const) {
      const expected = exhaustive(r, homogeneous);
      if (!expected) assert.equal(plan, null);
      else {
        assert.ok(plan);
        assert.equal(
          BigInt(plan.exactMse.numerator) * expected.q,
          BigInt(plan.exactMse.denominator) * expected.p,
        );
      }
    }
  }
});
test('recipe/integer identity is bound, without pretending it is authenticity', () => {
  const r = request(),
    old = planSharedMeasurementBudget(r);
  assert.equal(old.modelDigest, planSharedMeasurementBudget(r).modelDigest);
  assert.notEqual(
    old.modelDigest,
    planSharedMeasurementBudget({ ...r, forecastId: 'different' }).modelDigest,
  );
  assert.notEqual(
    old.modelDigest,
    planSharedMeasurementBudget({ ...r, timeBudgetTicks: 7 }).modelDigest,
  );
  assert.throws(() => planSharedMeasurementBudget({ ...r, scoreScale: 0 }), /Invalid/);
  assert.throws(() => planSharedMeasurementBudget({ ...r, targetDigest: 'unbound' }), /Invalid/);
});

test('sparse arrays cannot create zero-cost fragments or unfrozen fixed recipes', () => {
  const r = request();
  const recipe = r.groups[0]!.recipes[0]!;
  assert.throws(
    () =>
      planSharedMeasurementBudget({
        ...r,
        groups: [
          {
            id: 'zz',
            recipes: [
              {
                ...recipe,
                streams: [{ ...recipe.streams[0]!, fragmentTicks: new Array<number>(1) }],
              },
            ],
          },
        ],
        fixedRecipeIds: ['d'],
      }),
    /complete-attempt/,
  );
  assert.throws(
    () => planSharedMeasurementBudget({ ...r, fixedRecipeIds: new Array<string>(2) }),
    /Fixed recipe/,
  );
});
