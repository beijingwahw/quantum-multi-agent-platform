import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  compileDartTileCode,
  type DartTileCodeRequest,
  type TileDart,
  type DartOperator,
} from '../src/research/dart-tile-code.js';
function torus(): DartTileCodeRequest {
  const L = 2,
    mod = (v: number) => (v + L) % L,
    q = (x: number, y: number) => mod(x) + ',' + mod(y),
    id = (x: number, y: number, d: number) => q(x, y) + ':' + d;
  const dirs = [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ],
    darts: TileDart[] = [],
    quadrilaterals: string[] = [];
  // directions E,N,W,S, CCW rotation. Face on the left of each oriented edge.
  for (let x = 0; x < L; x++)
    for (let y = 0; y < L; y++) {
      quadrilaterals.push(q(x, y));
      for (const [d, [dx, dy]] of dirs.entries()) {
        const [fx, fy] =
          d === 0 ? [x, y] : d === 1 ? [x - 1, y] : d === 2 ? [x - 1, y - 1] : [x, y - 1];
        const edge =
          d === 0
            ? 'h' + q(x, y)
            : d === 1
              ? 'v' + q(x, y)
              : d === 2
                ? 'h' + q(x - 1, y)
                : 'v' + q(x, y - 1);
        darts.push({
          id: id(x, y, d),
          edge,
          vertex: q(x, y),
          face: q(fx, fy),
          reverse: id(x + dx!, y + dy!, (d + 2) % 4),
          rotateNext: id(x, y, (d + 1) % 4),
        });
      }
    }
  const positions = quadrilaterals.flatMap((m) => [
    { quadrilateral: m, i: 0, j: 0, pauli: 'X' as const, locus: m, referenceDart: m + ':0' },
    { quadrilateral: m, i: 1, j: 0, pauli: 'Z' as const, locus: m, referenceDart: m + ':0' },
  ]);
  const term = (operators: DartOperator[]) => ({ groupWord: [], x: 0, y: 0, operators });
  const f = [{ kind: 'rotate' as const, steps: -1 }, { kind: 'reverse' as const }];
  return {
    geometryId: 'square-torus',
    darts,
    quadrilaterals,
    transitions: [],
    gridSize: 1,
    positions,
    tiles: [
      {
        id: 'star',
        pauli: 'X',
        terms: [0, 1, 2, 3].map((steps) => term([{ kind: 'rotate', steps }])),
      },
      {
        id: 'face',
        pauli: 'Z',
        terms: [0, 1, 2, 3].map((k) => term(Array.from({ length: k }, () => f).flat())),
      },
    ],
    placements: positions.map((p) => ({
      quadrilateral: p.quadrilateral,
      i: p.i,
      j: p.j,
      pauli: p.pauli,
      tileId: p.pauli === 'X' ? 'star' : 'face',
    })),
    maxWork: 100000,
  };
}
test('dart rotation and face permutation build the periodic 2x2 toric CSS rank', () => {
  const r = compileDartTileCode(torus());
  assert.equal(r.n, 8);
  assert.equal(r.rankX, 3);
  assert.equal(r.rankZ, 3);
  assert.equal(r.logicalQubits, 2);
  assert.equal(r.maximumOriginalCheckWeight, 4);
});
test('orientation reversal terms cancel the same underlying edge, while operator order matters', () => {
  const m = torus();
  const t = m.tiles[0]!;
  const zero = { groupWord: [], x: 0, y: 0, operators: [] };
  const reverse = { groupWord: [], x: 0, y: 0, operators: [{ kind: 'reverse' as const }] };
  const r = compileDartTileCode({
    ...m,
    tiles: [{ ...t, terms: [...t.terms, zero, reverse] }, m.tiles[1]!],
  });
  assert.equal(r.logicalQubits, 2);
  assert.throws(
    () =>
      compileDartTileCode({
        ...m,
        tiles: [t, { ...m.tiles[1]!, terms: [{ groupWord: [], x: 0, y: 0, operators: [] }] }],
      }),
    /do not commute/,
  );
});
test('invalid reversal, missing physical placements, and work cap fail explicitly', () => {
  const m = torus();
  assert.throws(
    () =>
      compileDartTileCode({
        ...m,
        darts: m.darts.map((d, i) => (i === 0 ? { ...d, reverse: d.id } : d)),
      }),
    /Invalid dart/,
  );
  assert.throws(
    () => compileDartTileCode({ ...m, placements: m.placements.slice(1) }),
    /Missing X/,
  );
  assert.throws(() => compileDartTileCode({ ...m, maxWork: 1 }), /work budget/);
});
test('reversing noncommuting dart words changes support even when CSS rank is retained', () => {
  const m = torus(),
    base = compileDartTileCode(m);
  const other = {
    ...m.tiles[1]!,
    terms: m.tiles[1]!.terms.map((t) => ({ ...t, operators: [...t.operators].reverse() })),
  };
  const changed = compileDartTileCode({ ...m, tiles: [m.tiles[0]!, other] });
  assert.equal(changed.logicalQubits, base.logicalQubits);
  assert.notEqual(changed.codeDigest, base.codeDigest);
});
test('declared group transitions and periodic placement aliases are checked', () => {
  const m = torus(),
    images = m.quadrilaterals.map((q) => {
      const [x, y] = q.split(',').map(Number);
      return ((x! + 1) % 2) + ',' + y;
    });
  const shifted = {
    ...m.tiles[0]!,
    terms: m.tiles[0]!.terms.map((t) => ({ ...t, groupWord: ['east'] })),
  };
  const s = compileDartTileCode({
    ...m,
    transitions: [{ generator: 'east', images, reflection: true }],
    tiles: [shifted, m.tiles[1]!],
  });
  assert.equal(s.logicalQubits, 2);
  const alias = { ...m.positions[0]!, i: 2 },
    p = { ...m.placements[0]!, i: 2 };
  assert.equal(
    compileDartTileCode({
      ...m,
      gridSize: 2,
      positions: [...m.positions, alias],
      placements: [...m.placements, p],
    }).logicalQubits,
    2,
  );
  const empty = { id: 'empty', pauli: 'X' as const, terms: [] };
  assert.throws(
    () =>
      compileDartTileCode({
        ...m,
        gridSize: 2,
        positions: [...m.positions, alias],
        placements: [...m.placements, { ...p, tileId: 'empty' }],
        tiles: [...m.tiles, empty],
      }),
    /alias/,
  );
});
