import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { MinCostFlow } from '../src/core/min-cost-flow.js';
import { MinCostFlowPotentials } from '../src/core/min-cost-flow-potentials.js';

test('bounded FIFO retains 100 seeded cold/incremental flow, potential and operation-count trajectories', () => {
  let seed = 1881;
  const rng = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
  const digest = createHash('sha256');
  for (let trial = 0; trial < 100; trial++) {
    const n = 3 + rng(6),
      a = new MinCostFlowPotentials(n);
    const edges: Array<[number, number, number, number]> = [];
    const add = (u: number, v: number, cap: number, cost: number) => {
      edges.push([u, v, cap, cost]);
      a.addEdge(u, v, cap, cost);
    };
    for (let u = 0; u < n; u++)
      for (let v = u + 1; v < n; v++) if (rng(3)) add(u, v, 1 + rng(3), rng(15) - 8);
    let cumulativeCost = 0;
    for (let step = 0; step < 3; step++) {
      const result = a.run(0, n - 1);
      cumulativeCost += result.cost;
      digest.update(JSON.stringify([trial, step, result, a.metrics(), a.getPotentials()]));
      const cold = new MinCostFlow(n);
      for (const edge of edges) cold.addEdge(...edge);
      assert.equal(cumulativeCost, cold.run(0, n - 1).cost);
      const u = rng(n - 1),
        v = u + 1 + rng(n - u - 1);
      add(u, v, 1 + rng(2), rng(7) - 3);
    }
  }
  // Captured from the pre-ring implementation, then independently compared
  // with the candidate on every individual result, potential and counter.
  assert.equal(
    digest.digest('hex'),
    '40f1fd13e27cf5665389b53fba7764c6968a229276a6f62e125a990f908a2fae',
  );
});
