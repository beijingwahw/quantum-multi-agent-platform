import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  planNeutralAtomAuxiliaryPlanes as plan,
  type NeutralAtomAuxiliaryPlanesRequest,
} from '../src/research/neutral-atom-auxiliary-planes.js';
const r: NeutralAtomAuxiliaryPlanesRequest = {
  contextId: 'crossing',
  coordinateUnit: 'grid',
  tickUnit: 'tick',
  minimumSeparation: 2,
  maximumHeight: 4,
  maximumSpeedUnitsPerTick: 2,
  maxColorWork: 1000,
  atoms: [
    { id: 'a', from: [-4, 0], to: [4, 0] },
    { id: 'b', from: [0, -4], to: [0, 4] },
    { id: 'c', from: [4, 4], to: [-4, -4] },
  ],
};
test('three planar paths cross at a common instant; exact three-level plan replays continuously', () => {
  const a = plan(r);
  assert.equal(a.conflictEdges.length, 3);
  assert.equal(a.minimumLevels, 3);
  assert.equal(a.proof?.geometryAdmitted, true);
  const b = plan({ ...r, maximumHeight: 2 });
  assert.equal(b.minimumLevels, null);
  assert.equal(b.status, 'height-cap-infeasible-in-declared-family');
  assert.throws(() => plan({ ...r, maxColorWork: 1 }), /budget/);
});
test('noncrossing equal translation requires only one height level', () => {
  const a = plan({
    ...r,
    maximumHeight: 0,
    atoms: [
      { id: 'a', from: [0, 0], to: [3, 0] },
      { id: 'b', from: [0, 2], to: [3, 2] },
    ],
  });
  assert.equal(a.minimumLevels, 1);
  assert.equal(a.proof?.geometryAdmitted, true);
  assert.throws(
    () =>
      plan({
        ...r,
        atoms: [
          { id: 'a', from: [0, 0], to: [3, 0] },
          { id: 'b', from: [0, 1], to: [3, 2] },
        ],
      }),
    /Unsafe planar/,
  );
});

test('all 24 four-site permutations match an independent color census', () => {
  const sites = [
    [0, 0],
    [4, 0],
    [4, 4],
    [0, 4],
  ] as const;
  const used = new Set<number>(),
    dest: number[] = [];
  function run() {
    if (dest.length < 4) {
      for (let i = 0; i < 4; i++)
        if (!used.has(i)) {
          used.add(i);
          dest.push(i);
          run();
          dest.pop();
          used.delete(i);
        }
      return;
    }
    const atoms = sites.map((from, i) => ({ id: String(i), from, to: sites[dest[i]!]! }));
    const edges: Array<[number, number]> = [];
    for (let i = 0; i < 4; i++)
      for (let j = i + 1; j < 4; j++) {
        const a = atoms[i]!,
          b = atoms[j]!,
          px = a.from[0] - b.from[0],
          py = a.from[1] - b.from[1],
          vx = a.to[0] - b.to[0] - px,
          vy = a.to[1] - b.to[1] - py,
          A = vx * vx + vy * vy,
          B = 2 * (px * vx + py * vy),
          C = px * px + py * py - 4;
        if (C < 0 || A + B + C < 0 || (A > 0 && B < 0 && -B < 2 * A && B * B > 4 * A * C))
          edges.push([i, j]);
      }
    let minimum = 4;
    for (let k = 1; k <= 4; k++) {
      let feasible = false;
      for (let word = 0; word < k ** 4; word++) {
        const color = Array.from({ length: 4 }, (_, i) => Math.floor(word / k ** i) % k);
        if (edges.every(([i, j]) => color[i] !== color[j])) {
          feasible = true;
          break;
        }
      }
      if (feasible) {
        minimum = k;
        break;
      }
    }
    const a = plan({ ...r, maximumHeight: 6, atoms });
    assert.equal(a.minimumLevels, minimum);
    assert.equal(a.proof?.geometryAdmitted, true);
  }
  run();
});
