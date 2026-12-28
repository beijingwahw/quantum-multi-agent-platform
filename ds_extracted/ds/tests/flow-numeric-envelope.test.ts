import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MinCostFlow } from '../src/core/min-cost-flow.js';
import { MinCostFlowPotentials } from '../src/core/min-cost-flow-potentials.js';
for (const Impl of [MinCostFlow, MinCostFlowPotentials]) {
  test(
    Impl.name +
      ' rejects nonfinite costs, out-of-range endpoints and aggregate overflow before graph mutation',
    () => {
      const f = new Impl(2);
      assert.throws(() => f.addEdge(0, 1, 1, NaN), /finite/);
      assert.throws(() => f.addEdge(0, 1, Number.MAX_VALUE, -2), /envelope/);
      assert.throws(() => f.addEdge(0, 1, Infinity, 0), /finite/);
      assert.throws(() => f.addEdge(0, 2, 1, 0), /out of range/);
      const e = f.addEdge(0, 1, 1, -2);
      assert.equal(e.idx, 0);
      assert.equal(e.cap, 1);
      assert.throws(() => f.run(0, 0), /must differ/);
      assert.deepEqual(f.run(0, 1), { flow: 1, cost: -2 });
    },
  );
  test(
    Impl.name + ' bounds aggregate original capacity even when each edge alone is finite',
    () => {
      const f = new Impl(2),
        c = 2 ** 1019;
      f.addEdge(0, 1, c, -1);
      f.addEdge(0, 1, c, -1);
      assert.throws(() => f.addEdge(0, 1, c, -1), /envelope/);
      assert.deepEqual(f.run(0, 1), { flow: 2 * c, cost: -2 * c });
    },
  );
}

test('legacy arbitrary non-topological graph detects an initial negative cycle, while a backward-edge DAG solves', () => {
  const bad = new MinCostFlow(3);
  bad.addEdge(0, 1, 1, -2);
  bad.addEdge(1, 0, 1, 0);
  bad.addEdge(1, 2, 1, 0);
  assert.throws(() => bad.run(0, 2), /negative cycle/);
  const good = new MinCostFlow(3);
  good.addEdge(1, 0, 1, -2);
  good.addEdge(0, 2, 1, 0);
  assert.deepEqual(good.run(1, 2), { flow: 1, cost: -2 });
});

test('potential injection refuses finite but extreme gauges outside the supported arithmetic envelope', () => {
  const f = new MinCostFlowPotentials(2);
  assert.throws(
    () => f.injectPotentials([Number.MAX_VALUE, Number.MAX_VALUE]),
    /arithmetic envelope/,
  );
  assert.equal(f.getPotentials(), null);
});
