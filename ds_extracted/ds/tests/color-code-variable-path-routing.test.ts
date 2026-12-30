import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  solveColorCodeVariableTwoPhaseRouting,
  type ColorCodeVariableRouteRequest,
} from '../src/research/color-code-variable-path-routing.js';
import {
  solveColorCodeTwoPhasePlacement,
  validateColorCodeTwoPhasePlacement,
} from '../src/research/color-code-two-phase-routing.js';

const demands = Array.from({ length: 3 }, (_, i) => ({
  id: 'd' + i,
  control: 'c' + i,
  target: 't' + i,
}));
const fixed = demands.map((d, i) => ({ id: d.id, vertices: [d.control, 'a' + i, 'x', d.target] }));
const edges: Array<readonly [string, string]> = fixed.flatMap((p) =>
  p.vertices.slice(1).map((v, i) => [p.vertices[i]!, v] as const),
);
const r: ColorCodeVariableRouteRequest = {
  edges: [...edges, ['c2', 'b2'], ['b2', 't2']],
  demands,
  maxHops: 3,
  maxPathExpansions: 1000,
  maxPlacementTrials: 1000,
};

test('variable paths resolve a triple shared-vertex obstruction in the fixed-path reference', () => {
  assert.equal(
    solveColorCodeTwoPhasePlacement({ edges: r.edges, paths: fixed }, 1000).status,
    'infeasible',
  );
  const result = solveColorCodeVariableTwoPhaseRouting(r);
  assert.equal(result.status, 'feasible');
  assert.ok(result.paths.find((p) => p.id === 'd2')!.vertices.includes('b2'));
  assert.ok(
    validateColorCodeTwoPhasePlacement({ edges: r.edges, paths: result.paths }, result.placements),
  );
  assert.equal(
    solveColorCodeVariableTwoPhaseRouting({ ...r, maxHops: 2 }).status,
    'infeasible-within-hop-cap',
  );
});
test('route and candidate caps never assert infeasibility without completing enumeration', () => {
  const a = solveColorCodeVariableTwoPhaseRouting({ ...r, maxPathExpansions: 0 });
  assert.equal(a.status, 'budget-exhausted');
  assert.equal(a.enumerationComplete, false);
  const b = solveColorCodeVariableTwoPhaseRouting({ ...r, maxPlacementTrials: 1 });
  assert.equal(b.status, 'budget-exhausted');
  assert.equal(
    solveColorCodeVariableTwoPhaseRouting({
      ...r,
      demands: [],
      maxPathExpansions: 0,
      maxPlacementTrials: 0,
    }).status,
    'feasible',
  );
  assert.throws(
    () =>
      solveColorCodeVariableTwoPhaseRouting({
        ...r,
        demands: [...r.demands, { id: 'other', control: 'c0', target: 'b2' }],
      }),
    /endpoint/,
  );
});
test('32 independent graph/path/phase enumerations validate bounded completeness', () => {
  let seed = 731;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  const labels = ['c0', 't0', 'c1', 't1', 'u', 'v', 'w', 'z'];
  for (let trial = 0; trial < 32; trial++) {
    const edges: Array<readonly [string, string]> = [];
    for (let i = 0; i < labels.length; i++)
      for (let j = i + 1; j < labels.length; j++)
        if (draw(3) === 0) edges.push([labels[i]!, labels[j]!]);
    // Ensure every endpoint appears in the graph, not necessarily connected.
    for (const [a, b] of [
      ['c0', 'u'],
      ['t0', 'v'],
      ['c1', 'w'],
      ['t1', 'z'],
    ] as const)
      if (!edges.some(([x, y]) => (x === a && y === b) || (x === b && y === a))) edges.push([a, b]);
    const d = demands.slice(0, 2),
      endpoints = new Set(d.flatMap((x) => [x.control, x.target]));
    const domains = d.map((x) => {
      const choices: Array<{ path: string[]; a: number; phase: number }> = [];
      function visit(path: string[]) {
        const u = path.at(-1)!;
        if (u === x.target) {
          for (let a = 1; a < path.length - 1; a++)
            for (const phase of [0, 1]) choices.push({ path: [...path], a, phase });
          return;
        }
        if (path.length === 5) return;
        for (const v of labels) {
          if (path.includes(v) || (endpoints.has(v) && v !== x.target)) continue;
          if (edges.some(([a, b]) => (a === u && b === v) || (b === u && a === v)))
            visit([...path, v]);
        }
      }
      visit([x.control]);
      return choices;
    });
    let feasible = false;
    for (const a of domains[0]!)
      for (const b of domains[1]!) {
        const seen = new Map<string, number>();
        let valid = true;
        for (const c of [a, b])
          for (const [i, v] of c.path.entries()) {
            const mask = i === c.a ? 3 : 1 << (i < c.a ? c.phase : 1 - c.phase);
            const old = seen.get(v) ?? 0;
            if (old & mask) valid = false;
            seen.set(v, old | mask);
          }
        if (valid) feasible = true;
      }
    const actual = solveColorCodeVariableTwoPhaseRouting({
      edges,
      demands: d,
      maxHops: 4,
      maxPathExpansions: 100000,
      maxPlacementTrials: 100000,
    });
    assert.equal(actual.status, feasible ? 'feasible' : 'infeasible-within-hop-cap');
  }
});
