import { test } from 'node:test';
import assert from 'node:assert/strict';
import { propagateJobShopResourceOrders } from '../src/core/job-shop-resource-propagation.js';
import {
  propagateJobShopWindows,
  validateJobShopSchedule,
  type JobShopOperation,
} from '../src/core/job-shop-windows.js';

test('forced unary order is replayable from forbidden reverse window, without declaring feasibility', () => {
  const operations: JobShopOperation[] = [
    { id: 'P', resource: 'x', duration: 2 },
    { id: 'A', resource: 'm', duration: 2, after: ['P'] },
    { id: 'B', resource: 'm', duration: 2 },
    { id: 'Q', resource: 'y', duration: 2, after: ['B'] },
  ];
  const r = propagateJobShopResourceOrders(operations, 4, 1000);
  assert.equal(r.status, 'not-ruled-out');
  assert.deepEqual(r.forcedOrders, [
    { before: 'B', after: 'A', forbiddenReverseEarliestFinish: 4, forbiddenReverseLatestStart: 0 },
  ]);
  assert.ok(r.operations.find((x) => x.id === 'A')!.after?.includes('B'));
  assert.deepEqual(operations[1]!.after, ['P']); // caller not mutated
});
test('interval energy detects mandatory overload that precedence and resource total alone miss', () => {
  const ops: JobShopOperation[] = [
    { id: 'P', resource: 'x', duration: 1 },
    ...['A', 'B', 'C'].map((id) => ({ id, resource: 'm', duration: 2, after: ['P'] })),
    { id: 'Q', resource: 'x', duration: 1, after: ['A', 'B', 'C'] },
  ];
  assert.equal(propagateJobShopWindows(ops, 6).status, 'not-ruled-out');
  const r = propagateJobShopResourceOrders(ops, 6, 1000);
  assert.equal(r.status, 'infeasible');
  assert.deepEqual(r.proof, {
    kind: 'energetic-overload',
    resource: 'm',
    interval: [1, 5],
    minimumRequiredWork: 6,
    contributions: [
      { id: 'A', work: 2 },
      { id: 'B', work: 2 },
      { id: 'C', work: 2 },
    ],
  });
});
test('64 small independent exhaustive witnesses are never removed by forced orders or energy filtering', () => {
  let seed = 91;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  let feasibleCases = 0,
    proved = 0;
  for (let k = 0; k < 64; k++) {
    const n = 4,
      h = 4 + draw(4);
    const ops = Array.from({ length: n }, (_, i): JobShopOperation => ({
      id: 'o' + i,
      resource: 'm' + draw(2),
      duration: 1 + draw(3),
      after: Array.from({ length: i }, (_, j) => 'o' + j).filter(() => draw(4) === 0),
    }));
    const r = propagateJobShopResourceOrders(ops, h, 100000);
    let feasible = 0;
    const starts = new Map<string, number>();
    function visit(i: number) {
      if (i < n) {
        for (let s = 0; s + ops[i]!.duration <= h; s++) {
          starts.set(ops[i]!.id, s);
          visit(i + 1);
        }
        return;
      }
      if (validateJobShopSchedule(ops, starts, h) === null) return;
      feasible++;
      assert.notEqual(r.status, 'infeasible');
      assert.notEqual(validateJobShopSchedule(r.operations, starts, h), null);
      if (r.windows)
        for (const [id, w] of r.windows)
          assert.ok(starts.get(id)! >= w.earliest && starts.get(id)! <= w.latest);
    }
    visit(0);
    if (feasible > 0) feasibleCases++;
    if (r.status === 'infeasible') {
      proved++;
      assert.equal(feasible, 0);
    }
  }
  assert.ok(feasibleCases > 5 && proved > 5);
});
test('tiny work budget yields unknown rather than false proof', () => {
  const ops: JobShopOperation[] = [
    { id: 'A', resource: 'm', duration: 1 },
    { id: 'B', resource: 'm', duration: 1 },
  ];
  const r = propagateJobShopResourceOrders(ops, 2, 0);
  assert.equal(r.status, 'budget-exhausted');
  assert.equal(r.proof, null);
  assert.equal(r.work, 0);
  assert.throws(() => propagateJobShopResourceOrders(ops, 2, -1), /Invalid/);
});
