import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifySingleSwapTransition,
  solveExactSwapBoundary,
  verifySwapBoundaryWitness,
  type SwapEdge,
} from '../src/research/matching-consistent-swap-routing.js';
const square: SwapEdge[] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 0],
];
const model = (destinations: number[], edges: SwapEdge[] = square) => ({
  contextId: 'fixed',
  sites: destinations.length,
  edges,
  destinations,
  maxMatchings: 100,
  maxStates: 1000,
  maxTransitions: 50000,
});
test('four-cycle local move cannot be one SWAP layer; exact depth three vs two disjoint exchanges', () => {
  const rotation = { ...model([1, 2, 3, 0]), feedbackVertices: [0] };
  const c = certifySingleSwapTransition(rotation);
  assert.equal(c.localMoves, true);
  assert.equal(c.fullInvolution, false);
  assert.equal(c.restrictedInvolution, false);
  assert.equal(c.oneLayerFeasible, false);
  assert.equal(c.unrestrictedSwapCountLowerBound, 3);
  const optimum = solveExactSwapBoundary(rotation);
  assert.equal(optimum.depth, 3);
  assert.equal(optimum.swapCount, 3);
  assert.equal(verifySwapBoundaryWitness(rotation, optimum.layers!).valid, true);
  const exchange = { ...model([1, 0, 3, 2]), feedbackVertices: [0] };
  assert.equal(certifySingleSwapTransition(exchange).oneLayerFeasible, true);
  assert.equal(solveExactSwapBoundary(exchange).depth, 1);
  assert.throws(() => certifySingleSwapTransition({ ...rotation, feedbackVertices: [] }), /forest/);
  assert.throws(
    () =>
      verifySwapBoundaryWitness(rotation, [
        [
          [0, 1],
          [1, 2],
        ],
      ]),
    /matching/,
  );
});
test('disconnected targets, unknown permutations and budgets cannot claim optimality', () => {
  const target = model(
    [2, 1, 0, 3],
    [
      [0, 1],
      [2, 3],
    ],
  );
  assert.equal(solveExactSwapBoundary(target).status, 'unreachable');
  assert.throws(() => solveExactSwapBoundary(model([1, 1, 0, 3])), /permutation/);
  assert.throws(
    () =>
      solveExactSwapBoundary(
        model(
          [1, 2, 3, 0],
          [
            [0, 1],
            [1, 0],
          ],
        ),
      ),
    /duplicate/,
  );
  for (const caps of [{ maxMatchings: 1 }, { maxStates: 1 }, { maxTransitions: 1 }]) {
    const result = solveExactSwapBoundary({ ...model([1, 2, 3, 0]), ...caps });
    assert.equal(result.status, 'budget-exceeded');
    assert.equal(result.lexicographicOptimalityProven, false);
    assert.equal(result.layers, null);
  }
  assert.equal(solveExactSwapBoundary({ ...model([0, 1, 2, 3]), maxTransitions: 1 }).depth, 0);
});
test('independent exhaustive edge-subset reference agrees on all 48 square and path permutations', () => {
  const perms = (xs: number[]): number[][] =>
    xs.length === 0
      ? [[]]
      : xs.flatMap((x, i) => perms(xs.filter((_, j) => i !== j)).map((tail) => [x, ...tail]));
  for (const edges of [square, square.slice(0, 3)]) {
    const matchings: SwapEdge[][] = [];
    for (let mask = 1; mask < 1 << edges.length; mask++) {
      const layer = edges.filter((_, i) => mask & (1 << i));
      if (new Set(layer.flat()).size === layer.length * 2) matchings.push(layer);
    }
    const reference = new Map<string, [number, number]>([['0,1,2,3', [0, 0]]]);
    let frontier = ['0,1,2,3'],
      depth = 0;
    while (frontier.length) {
      const next = new Map<string, number>();
      for (const key of frontier)
        for (const layer of matchings) {
          // Reference maintains destination of each occupant, not site occupants.
          const old = key.split(',').map(Number);
          const candidate = old
            .map((site) => {
              const edge = layer.find((e) => e.includes(site));
              return edge === undefined ? site : edge[0] === site ? edge[1] : edge[0];
            })
            .join(',');
          if (reference.has(candidate)) continue;
          const cost = reference.get(key)![1] + layer.length;
          next.set(candidate, Math.min(cost, next.get(candidate) ?? Infinity));
        }
      depth++;
      for (const [key, cost] of next) reference.set(key, [depth, cost]);
      frontier = [...next.keys()];
    }
    for (const d of perms([0, 1, 2, 3])) {
      const r = model(d, edges),
        actual = solveExactSwapBoundary(r);
      assert.deepEqual([actual.depth, actual.swapCount], reference.get(d.join(',')));
      const one = certifySingleSwapTransition({
        ...r,
        feedbackVertices: edges.length === 4 ? [0] : [],
      });
      assert.equal(one.oneLayerFeasible, actual.depth! <= 1);
    }
  }
});
