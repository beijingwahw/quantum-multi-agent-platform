import assert from 'node:assert/strict';
import test from 'node:test';
import {
  optimizeBoundedMappingMerge,
  optimizeBoundedLoopMappings,
  selectRobustMappingPrediction,
  type BoundedMappingRequest,
} from '../src/research/bounded-multi-mapping.js';

const line = [
  [0, 1],
  [1, 2],
  [2, 3],
] as const;
const identity = [0, 1, 2, 3];
const reversed = [3, 2, 1, 0];

function replay(layout: readonly number[], swaps: ReadonlyArray<readonly [number, number]>) {
  const physical = [...layout];
  for (const [left, right] of swaps) {
    assert.ok(Math.abs(left - right) === 1);
    const l = physical.indexOf(left);
    const r = physical.indexOf(right);
    [physical[l], physical[r]] = [physical[r]!, physical[l]!];
  }
  return physical;
}

// Independent formula for a line: invert relative order of physical tokens.
function inversionDistance(a: readonly number[], b: readonly number[]): number {
  const positions = [...a.keys()].sort((i, j) => a[i]! - a[j]!);
  let count = 0;
  for (let i = 0; i < positions.length; i++)
    for (let j = i + 1; j < positions.length; j++) {
      if (b[positions[i]!]! > b[positions[j]!]!) count++;
    }
  return count;
}
function permutations(xs: readonly number[]): number[][] {
  if (xs.length === 0) return [[]];
  return xs.flatMap((x, i) =>
    permutations(xs.filter((_, j) => i !== j)).map((tail) => [x, ...tail]),
  );
}
test('bounded multiple mappings remove immediate join repairs, while one layout pays exact graph distance', () => {
  const request = {
    qubits: 4,
    edges: line,
    incoming: [
      { id: 'then', layout: identity, weight: 3 },
      { id: 'else', layout: reversed, weight: 2 },
    ],
    candidates: [
      { id: 'id', layout: identity },
      { id: 'rev', layout: reversed },
    ],
    budget: 1,
  };
  const single = optimizeBoundedMappingMerge(request);
  const multiple = optimizeBoundedMappingMerge({ ...request, budget: 2 });
  assert.equal(single.status, 'optimal-in-declared-candidates');
  assert.equal(single.weightedCost, 12);
  assert.deepEqual(single.representativeIds, ['id']);
  assert.equal(multiple.weightedCost, 0);
  assert.deepEqual(multiple.representativeIds, ['id', 'rev']);
  assert.deepEqual(replay(reversed, single.repairs[1]!.swaps), identity);
  assert.equal(single.repairs[1]!.swaps.length, 6);
});

test('candidate continuation cost can outweigh a cheap repair and zero-weight outcomes stay feasible', () => {
  const request = {
    qubits: 4,
    edges: line,
    incoming: [
      { id: 'then', layout: identity, weight: 3 },
      { id: 'rare', layout: reversed, weight: 0, maxRepairSwaps: 0 },
    ],
    candidates: [
      { id: 'id', layout: identity, continuationCost: 20 },
      { id: 'rev', layout: reversed },
    ],
    budget: 2,
  };
  const result = optimizeBoundedMappingMerge(request);
  assert.deepEqual(result.representativeIds, ['rev']);
  assert.equal(result.weightedCost, 18);
  assert.equal(result.repairs[1]!.swaps.length, 0);
  const impossible = optimizeBoundedMappingMerge({
    ...request,
    candidates: [request.candidates[0]!],
    budget: 1,
  });
  assert.equal(impossible.status, 'infeasible');
  assert.equal(impossible.weightedCost, null);
});

test('disconnected graph fail-closed unless all required layouts are reachable', () => {
  const request = {
    qubits: 4,
    edges: [
      [0, 1],
      [2, 3],
    ] as const,
    incoming: [{ id: 'path', layout: identity, weight: 1 }],
    candidates: [{ id: 'unreachable', layout: reversed }],
    budget: 1,
  };
  assert.equal(optimizeBoundedMappingMerge(request).status, 'infeasible');
  assert.equal(
    optimizeBoundedMappingMerge({
      ...request,
      edges: [
        [0, 3],
        [1, 2],
      ],
    }).weightedCost,
    2,
  );
});

test('loop closure permits alternating reusable mappings with zero restoration for unknown iteration count', () => {
  const request = {
    qubits: 2,
    edges: [[0, 1]] as const,
    incoming: [{ id: 'entry', layout: [0, 1], weight: 1, maxRepairSwaps: 0 }],
    candidates: [
      {
        id: 'A',
        layout: [0, 1],
        backedges: [{ id: 'outA', layout: [1, 0], weight: 1, maxRepairSwaps: 0 }],
      },
      {
        id: 'B',
        layout: [1, 0],
        backedges: [{ id: 'outB', layout: [0, 1], weight: 0, maxRepairSwaps: 0 }],
      },
    ],
    budget: 2,
  };
  const result = optimizeBoundedLoopMappings(request);
  assert.equal(result.weightedCost, 0);
  assert.deepEqual(result.representativeIds, ['A', 'B']);
  assert.deepEqual(
    result.backedges.map((entry) => [entry.from, entry.repairs[0]!.representativeId]),
    [
      ['A', 'B'],
      ['B', 'A'],
    ],
  );
  assert.equal(optimizeBoundedLoopMappings({ ...request, budget: 1 }).status, 'infeasible');
});

test('exact weighted subset selection agrees with independent inversion-distance enumeration on 128 fixtures', () => {
  const layouts = permutations(identity);
  let state = 94627;
  const random = (n: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state >>> 8) % n;
  };
  for (let trial = 0; trial < 128; trial++) {
    const candidateLayouts = [...layouts];
    const candidates = Array.from({ length: 4 }, (_, i) => ({
      id: `C${i}`,
      layout: candidateLayouts.splice(random(candidateLayouts.length), 1)[0]!,
      continuationCost: random(4),
    }));
    const incoming = Array.from({ length: 5 }, (_, i) => ({
      id: `P${i}`,
      layout: layouts[random(layouts.length)]!,
      weight: random(9),
      maxRepairSwaps: random(8),
    }));
    const request = { qubits: 4, edges: line, candidates, incoming, budget: 1 + random(4) };
    let minimum = Infinity;
    for (let a = 0; a < 2; a++)
      for (let b = 0; b < 2; b++)
        for (let c = 0; c < 2; c++)
          for (let d = 0; d < 2; d++) {
            const selected = candidates.filter((_, i) => [a, b, c, d][i] === 1);
            if (selected.length === 0 || selected.length > request.budget) continue;
            const cost = incoming.reduce(
              (sum, row) =>
                sum +
                Math.min(
                  ...selected.map((candidate) => {
                    const distance = inversionDistance(row.layout, candidate.layout);
                    return distance > row.maxRepairSwaps
                      ? Infinity
                      : row.weight * (distance + candidate.continuationCost);
                  }),
                ),
              0,
            );
            minimum = Math.min(cost, minimum);
          }
    const result = optimizeBoundedMappingMerge(request);
    assert.equal(result.weightedCost, Number.isFinite(minimum) ? minimum : null);
    if (result.status === 'infeasible') continue;
    assert.ok(result.representativeIds.length <= request.budget);
    assert.equal(result.repairs.length, incoming.length);
    for (const repair of result.repairs) {
      const row = incoming.find(({ id }) => id === repair.incomingId)!;
      const candidate = candidates.find(({ id }) => id === repair.representativeId)!;
      assert.deepEqual(replay(row.layout, repair.swaps), candidate.layout);
      assert.equal(repair.swaps.length, inversionDistance(row.layout, candidate.layout));
      assert.ok(repair.swaps.length <= row.maxRepairSwaps);
    }
  }
});

test('rejects incomplete token layouts, duplicate edges and duplicate candidates, invalid weights and budget', () => {
  const base: BoundedMappingRequest = {
    qubits: 4,
    edges: line,
    incoming: [{ id: 'path', layout: identity, weight: 1 }],
    candidates: [{ id: 'id', layout: identity }],
    budget: 1,
  };
  assert.throws(
    () =>
      optimizeBoundedMappingMerge({
        ...base,
        incoming: [{ id: 'path', layout: [0, 0, 1, 2], weight: 1 }],
      }),
    /permutations/,
  );
  assert.throws(
    () =>
      optimizeBoundedMappingMerge({
        ...base,
        edges: [
          [0, 1],
          [1, 0],
        ],
      }),
    /unique/,
  );
  assert.throws(
    () =>
      optimizeBoundedMappingMerge({
        ...base,
        candidates: [
          { id: 'id', layout: identity },
          { id: 'id2', layout: identity },
        ],
      }),
    /distinct/,
  );
  assert.throws(
    () =>
      optimizeBoundedMappingMerge({
        ...base,
        incoming: [{ id: 'path', layout: identity, weight: -1 }],
      }),
    /weight/,
  );
  assert.throws(() => optimizeBoundedMappingMerge({ ...base, budget: 2 }), /budget/);
});

test('robust prediction separates minimax cost and regret over a probability interval', () => {
  const alternatives = [
    { id: 'fast-0', actualOutcomeCosts: [0, 10] as const },
    { id: 'fast-1', actualOutcomeCosts: [8, 1] as const },
    { id: 'neutral', actualOutcomeCosts: [5, 5] as const },
  ];
  const result = selectRobustMappingPrediction({
    probability: { lowerNumerator: 1, upperNumerator: 9, denominator: 10 },
    alternatives,
  });
  assert.equal(result.minimaxCostId, 'neutral');
  assert.equal(result.minimaxRegretId, 'neutral');
  assert.deepEqual(
    result.alternatives.map((row) => [row.worstCostNumerator, row.worstRegretNumerator]),
    [
      [90, 73],
      [73, 63],
      [50, 40],
    ],
  );
  const known = selectRobustMappingPrediction({
    probability: { lowerNumerator: 9, upperNumerator: 9, denominator: 10 },
    alternatives,
  });
  assert.equal(known.minimaxCostId, 'fast-1');
  assert.equal(known.minimaxRegretId, 'fast-1');
  const different = selectRobustMappingPrediction({
    probability: { lowerNumerator: 0, upperNumerator: 10, denominator: 10 },
    alternatives: [
      { id: 'A', actualOutcomeCosts: [0, 10] },
      { id: 'B', actualOutcomeCosts: [6, 6] },
    ],
  });
  assert.equal(different.minimaxCostId, 'B');
  assert.equal(different.minimaxRegretId, 'A');
  assert.throws(
    () =>
      selectRobustMappingPrediction({
        probability: { lowerNumerator: 2, upperNumerator: 1, denominator: 10 },
        alternatives,
      }),
    /upper probability/,
  );
});
