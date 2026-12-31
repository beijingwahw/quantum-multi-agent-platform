import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MinCostFlow } from '../src/core/min-cost-flow.js';
test('indexed residual edge insertion uses identical stable graph mutation and occupancy to legacy reference', () => {
  const a = new MinCostFlow(5),
    b = new MinCostFlow(5);
  const edges = [
    [0, 1, 2, 0],
    [0, 2, 1, 0],
    [1, 3, 1, -3],
    [1, 4, 1, -1],
    [2, 3, 1, -2],
    [3, 4, 2, 0],
  ] as const;
  const old = edges.map((e) => a.addEdge(e[0], e[1], e[2], e[3])),
    idx = edges.map((e) => b.addEdgeIndex(e[0], e[1], e[2], e[3]));
  assert.deepEqual(
    idx,
    old.map((e) => e.idx),
  );
  assert.deepEqual(a.run(0, 4), b.run(0, 4));
  for (const [i, e] of edges.entries())
    assert.equal(a.edgeOccupied(old[i]!), b.edgeOccupiedAt(e[0], idx[i]!));
  assert.throws(() => b.addEdgeIndex(0, 1, 1, NaN), /finite/);
});
