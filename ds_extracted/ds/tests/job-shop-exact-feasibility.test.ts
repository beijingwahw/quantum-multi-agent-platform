import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  propagateJobShopWindows,
  validateJobShopSchedule,
  type JobShopOperation,
} from '../src/core/job-shop-windows.js';
import {
  exactJobShopFeasibility,
  optimizeExactJobShopMakespan,
} from '../src/research/job-shop-exact-feasibility.js';

import { exactPropagatedJobShopFeasibility } from '../src/research/job-shop-propagated-search.js';

// Fisher–Thompson ft06, public OR-Library benchmark jobshop1.txt.
const ft06 = [
  [2, 1, 0, 3, 1, 6, 3, 7, 5, 3, 4, 6],
  [1, 8, 2, 5, 4, 10, 5, 10, 0, 10, 3, 4],
  [2, 5, 3, 4, 5, 8, 0, 9, 1, 1, 4, 7],
  [1, 5, 0, 5, 2, 5, 3, 3, 4, 8, 5, 9],
  [2, 9, 1, 3, 4, 5, 5, 4, 0, 3, 3, 1],
  [1, 3, 3, 3, 5, 9, 0, 10, 4, 4, 2, 1],
];
const operations: JobShopOperation[] = ft06.flatMap((row, job) =>
  Array.from({ length: 6 }, (_, i) => ({
    id: `${job}:${i}`,
    resource: String(row[2 * i]),
    duration: row[2 * i + 1]!,
    after: i === 0 ? [] : [`${job}:${i - 1}`],
  })),
);
test('ft06 nonempty H54 windows are not a proof of feasibility; H55 has an independently checked witness', () => {
  const windows = propagateJobShopWindows(operations, 54);
  assert.equal(windows.status, 'not-ruled-out');
  if (windows.status !== 'not-ruled-out') return;
  assert.equal(windows.timeIndexedVariables, 798);
  assert.deepEqual(exactJobShopFeasibility(operations, 54, 5000), {
    status: 'infeasible',
    nodes: 2043,
  });
  const yes = exactJobShopFeasibility(operations, 55, 5000);
  assert.equal(yes.status, 'feasible');
  if (yes.status !== 'feasible') return;
  assert.equal(validateJobShopSchedule(operations, yes.starts, 55), 55);
  assert.equal(validateJobShopSchedule(operations, yes.starts, 54), null);
  assert.deepEqual(exactJobShopFeasibility(operations, 54, 1), {
    status: 'budget-exhausted',
    nodes: 1,
  });
});

test('bounded search matches exhaustive small integer start enumeration', () => {
  let rng = 89;
  const draw = (n: number) => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return (rng >>> 16) % n;
  };
  for (let trial = 0; trial < 40; trial++) {
    const small = Array.from({ length: 4 }, (_, i): JobShopOperation => ({
      id: String(i),
      resource: String(draw(2)),
      duration: 1 + draw(3),
      after: i > 0 && draw(2) ? [String(i - 1)] : [],
    }));
    const h = 3 + draw(4);
    let found = false;
    for (let a = 0; a <= h; a++)
      for (let b = 0; b <= h; b++)
        for (let c = 0; c <= h; c++)
          for (let d = 0; d <= h; d++)
            if (
              validateJobShopSchedule(
                small,
                new Map([
                  ['0', a],
                  ['1', b],
                  ['2', c],
                  ['3', d],
                ]),
                h,
              ) !== null
            )
              found = true;
    const result = exactJobShopFeasibility(small, h, 1000);
    assert.equal(result.status, found ? 'feasible' : 'infeasible');
    if (result.status === 'feasible')
      assert.notEqual(validateJobShopSchedule(small, result.starts, h), null);
  }
  assert.throws(() => exactJobShopFeasibility(operations, 54, -1), /budget/);
  assert.throws(() => exactJobShopFeasibility([...operations, ...operations], 54, 1), /size/);
});

// Independently obtained SciPy/HiGHS time-indexed MILP witness (see script).
test('validates the independently solved H55 MILP witness', () => {
  const starts = [
    [6, 9, 16, 33, 40, 49],
    [0, 8, 15, 26, 40, 50],
    [0, 5, 9, 21, 30, 38],
    [11, 16, 22, 27, 30, 44],
    [13, 22, 25, 36, 50, 54],
    [8, 11, 17, 30, 45, 54],
  ];
  const witness = new Map(
    starts.flatMap((row, job) =>
      row.map((start, i) => [String(job) + ':' + String(i), start] as const),
    ),
  );
  assert.equal(validateJobShopSchedule(operations, witness, 55), 55);
  assert.equal(validateJobShopSchedule(operations, witness, 54), null);
});

test('exact makespan bisection proves the public optimum and preserves incumbent under budget exhaustion', () => {
  // Deliberately poor but complete serial schedule in input operation order.
  let t = 0;
  const serial = new Map(
    operations.map((op) => {
      const start = t;
      t += op.duration;
      return [op.id, start] as const;
    }),
  );
  const result = optimizeExactJobShopMakespan(operations, serial, 12000, 20);
  assert.equal(result.status, 'optimal');
  assert.equal(result.makespan, 55);
  assert.equal(result.lowerBound, 55);
  assert.equal(validateJobShopSchedule(operations, result.starts, 55), 55);
  const partial = optimizeExactJobShopMakespan(operations, serial, 1, 20);
  assert.equal(partial.status, 'budget-exhausted');
  assert.ok(partial.lowerBound <= 55 && partial.makespan >= 55);
  assert.equal(
    validateJobShopSchedule(operations, partial.starts, partial.makespan),
    partial.makespan,
  );
});

test('resource-preprocessed ft06 reference preserves exact H54/H55 answers and preserves unknown budget', () => {
  const a = exactPropagatedJobShopFeasibility(operations, 54, 100000, 5000);
  const b = exactPropagatedJobShopFeasibility(operations, 55, 100000, 5000);
  assert.equal(a.result.status, 'infeasible');
  assert.equal(b.result.status, 'feasible');
  if (b.result.status === 'feasible')
    assert.equal(validateJobShopSchedule(operations, b.result.starts, 55), 55);
  assert.ok(a.result.nodes <= 2043);
  assert.ok(a.propagation.forcedOrders.length > 0);
  const c = exactPropagatedJobShopFeasibility(operations, 54, 0, 0);
  assert.equal(c.result.status, 'budget-exhausted');
  assert.equal(c.propagation.status, 'budget-exhausted');
});
