import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  solveColorCodeTwoPhasePlacement,
  validateColorCodeTwoPhasePlacement,
  type ColorCodeRoutingInstance,
  type ColorCodeAuxiliaryPlacement,
} from '../src/research/color-code-two-phase-routing.js';

function instance(paths: ReadonlyArray<readonly string[]>): ColorCodeRoutingInstance {
  const edges: Array<readonly [string, string]> = [];
  for (const vertices of paths)
    for (let i = 1; i < vertices.length; i++) {
      const a = vertices[i - 1]!,
        b = vertices[i]!;
      if (!edges.some(([x, y]) => (x === a && y === b) || (y === a && x === b))) edges.push([a, b]);
    }
  return { edges, paths: paths.map((vertices, i) => ({ id: String(i), vertices })) };
}
const crossing = instance([
  ['c0', 'a0', 'x', 'y', 't0'],
  ['c1', 'x', 'y', 'a1', 't1'],
]);
test('crossing degree-three paths can share an edge in opposite phases', () => {
  const r = solveColorCodeTwoPhasePlacement(crossing, 100);
  assert.equal(r.status, 'feasible');
  if (r.status !== 'feasible') return;
  assert.ok(validateColorCodeTwoPhasePlacement(crossing, r.placements));
  const [a, b] = r.placements;
  assert.ok(a && b);
  assert.equal(a.auxiliary, 'a0');
  assert.equal(b.auxiliary, 'a1');
  assert.equal(a.controlPhase, b.controlPhase);
  assert.equal(
    validateColorCodeTwoPhasePlacement(crossing, [
      a,
      { ...b, controlPhase: (1 - b.controlPhase) as 0 | 1 },
    ]),
    false,
  );
  assert.equal(validateColorCodeTwoPhasePlacement(crossing, [{ ...a, auxiliary: 'x' }, b]), false);
  assert.equal(solveColorCodeTwoPhasePlacement(crossing, 1).status, 'budget-exhausted');
});
test('rejects invalid paths and proves triple intersection or no private auxiliary impossible', () => {
  const triple = instance([
    ['c0', 'a0', 'x', 't0'],
    ['c1', 'a1', 'x', 't1'],
    ['c2', 'a2', 'x', 't2'],
  ]);
  assert.deepEqual(solveColorCodeTwoPhasePlacement(triple, 100), {
    status: 'infeasible',
    candidatesExamined: 0,
  });
  assert.equal(
    solveColorCodeTwoPhasePlacement(
      instance([
        ['c0', 'x', 't0'],
        ['c1', 'x', 't1'],
      ]),
      100,
    ).status,
    'infeasible',
  );
  assert.throws(
    () => solveColorCodeTwoPhasePlacement({ ...crossing, edges: [] }, 100),
    /missing edge/,
  );
  assert.throws(
    () => solveColorCodeTwoPhasePlacement({ ...crossing, reservedDataVertices: ['x'] }, 100),
    /reserved/,
  );
  assert.throws(
    () =>
      solveColorCodeTwoPhasePlacement(
        instance([
          ['c0', 'a', 't0'],
          ['c0', 'b', 't1'],
        ]),
        100,
      ),
    /endpoint/,
  );
  assert.throws(() => solveColorCodeTwoPhasePlacement(crossing, -1), /budget/);
  assert.equal(validateColorCodeTwoPhasePlacement(crossing, []), false);
  assert.equal(solveColorCodeTwoPhasePlacement(instance([]), 0).status, 'feasible');
});

test('compressed-region search agrees with independent uncompressed occupancy enumeration', () => {
  let state = 8821;
  function draw(n: number) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state >>> 16) % n;
  }
  function reference(input: ColorCodeRoutingInstance): boolean {
    const counts = new Map<string, number>();
    for (const p of input.paths)
      for (const v of p.vertices) counts.set(v, (counts.get(v) ?? 0) + 1);
    const choices: ColorCodeAuxiliaryPlacement[] = [];
    function replay(): boolean {
      const seen = new Map<string, number>();
      for (const [i, p] of input.paths.entries()) {
        const choice = choices[i]!,
          a = p.vertices.indexOf(choice.auxiliary);
        for (const [k, v] of p.vertices.entries()) {
          const mask = k === a ? 3 : 1 << (k < a ? choice.controlPhase : 1 - choice.controlPhase);
          const before = seen.get(v) ?? 0;
          if (before & mask) return false;
          seen.set(v, before | mask);
        }
      }
      return true;
    }
    function enumerate(i: number): boolean {
      if (i === input.paths.length) return replay();
      const p = input.paths[i]!;
      for (const auxiliary of p.vertices.slice(1, -1))
        if (counts.get(auxiliary) === 1)
          for (const controlPhase of [0, 1] as const) {
            choices.push({ id: p.id, auxiliary, controlPhase });
            if (enumerate(i + 1)) return true;
            choices.pop();
          }
      return false;
    }
    return enumerate(0);
  }
  for (let trial = 0; trial < 64; trial++) {
    const paths = Array.from({ length: 3 }, (_, i) => {
      const shared = Array.from({ length: 3 }, (_, j) => 's' + j).filter(() => draw(2) === 0);
      const interior = shared.flatMap((v, j) => (draw(3) === 0 ? [v] : ['p' + i + ':' + j, v]));
      return ['c' + i, 'a' + i, ...interior, 't' + i];
    });
    const input = instance(paths);
    const expected = reference(input);
    const result = solveColorCodeTwoPhasePlacement(input, 10000);
    assert.equal(result.status, expected ? 'feasible' : 'infeasible');
    if (result.status === 'feasible')
      assert.ok(validateColorCodeTwoPhasePlacement(input, result.placements));
  }
});
