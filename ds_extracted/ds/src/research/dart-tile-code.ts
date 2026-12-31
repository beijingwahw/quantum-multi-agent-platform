import { createHash } from 'node:crypto';
import { gf2Rank, oddParity, binaryMaskToRow } from './binary-linear.js';
export interface TileDart {
  readonly id: string;
  readonly edge: string;
  readonly vertex: string;
  readonly face: string;
  readonly reverse: string;
  readonly rotateNext: string;
}
export interface TilePosition {
  readonly quadrilateral: string;
  readonly i: number;
  readonly j: number;
  readonly pauli: 'X' | 'Z';
  readonly locus: string;
  readonly referenceDart: string;
}
export type DartOperator =
  { readonly kind: 'reverse' } | { readonly kind: 'rotate'; readonly steps: number };
export interface TilePolynomialTerm {
  /** Quadrilateral transitions are applied in the listed order, then local x/y shift. */
  readonly groupWord: readonly string[];
  readonly x: number;
  readonly y: number;
  /** Oriented-edge operators are applied right-to-left, as in Eq. B7. */
  readonly operators: readonly DartOperator[];
}
export interface DartTileCodeRequest {
  readonly geometryId: string;
  readonly darts: readonly TileDart[];
  readonly quadrilaterals: readonly string[];
  readonly transitions: ReadonlyArray<{
    readonly generator: string;
    readonly images: readonly string[];
    readonly reflection: boolean;
  }>;
  readonly gridSize: number;
  readonly positions: readonly TilePosition[];
  readonly tiles: ReadonlyArray<{
    readonly id: string;
    readonly pauli: 'X' | 'Z';
    readonly terms: readonly TilePolynomialTerm[];
  }>;
  readonly placements: ReadonlyArray<{
    readonly quadrilateral: string;
    readonly i: number;
    readonly j: number;
    readonly pauli: 'X' | 'Z';
    readonly tileId: string;
  }>;
  readonly maxWork: number;
}
const int = (v: number, l: number, h: number) => Number.isSafeInteger(v) && v >= l && v <= h;
const txt = (v: string) => typeof v === 'string' && v.trim().length > 0 && v.length <= 256;
const arr = (v: unknown): boolean => Array.isArray(v);
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const sha = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const posKey = (q: string, i: number, j: number, p: string) => JSON.stringify([q, i, j, p]);
const locusKey = (p: string, l: string) => JSON.stringify([p, l]);
function unique(values: readonly string[], name: string) {
  if (
    !arr(values) ||
    Array.from(values).some((v) => !txt(v)) ||
    new Set(values).size !== values.length
  )
    throw new RangeError('Invalid duplicate ' + name);
  return new Set(values);
}
const count = (v: bigint) => {
  let c = 0;
  while (v !== 0n) {
    v &= v - 1n;
    c++;
  }
  return c;
};
/** arXiv:2612.40289v1 Appendix B Eq. B6/B7. Compile an explicitly
 * provided finite combinatorial map and tile placements, not a reconstructed
 * hyperbolic tessellation. Rotation and reversal are validated permutations;
 * their order matters. Quotient aliases cancel in GF(2). The checker
 * verifies equal supports at repeated declared aliases, full physical
 * locus coverage, commutation and ranks, not an unprovided group action.
 */
export function compileDartTileCode(r: DartTileCodeRequest) {
  if (
    !txt(r.geometryId) ||
    !arr(r.darts) ||
    !int(r.darts.length, 2, 2048) ||
    r.darts.length % 2 !== 0 ||
    !arr(r.positions) ||
    !int(r.positions.length, 1, 4096) ||
    !arr(r.transitions) ||
    r.transitions.length > 128 ||
    !arr(r.tiles) ||
    !int(r.tiles.length, 1, 128) ||
    !arr(r.placements) ||
    !int(r.placements.length, 1, 4096) ||
    !int(r.gridSize, 1, 128) ||
    !int(r.maxWork, 1, 2_000_000)
  )
    throw new RangeError('Invalid bounded dart tile geometry');
  let work = 0;
  const charge = (w = 1) => {
    if (work + w > r.maxWork) throw new RangeError('Dart tile work budget exceeded');
    work += w;
  };
  const quadrilaterals = unique(r.quadrilaterals, 'quadrilateral');
  if (quadrilaterals.size < 1 || quadrilaterals.size > 512)
    throw new RangeError('Invalid quadrilateral count');
  const darts = [...r.darts].sort((a, b) => cmp(a.id, b.id)),
    dartIds = unique(
      darts.map((d) => d.id),
      'dart',
    ),
    dartMap = new Map(darts.map((d) => [d.id, d]));
  const byEdge = new Map<string, string[]>(),
    byVertex = new Map<string, string[]>(),
    byFace = new Map<string, string[]>();
  for (const d of darts) {
    if (
      !txt(d.edge) ||
      !txt(d.vertex) ||
      !txt(d.face) ||
      !dartIds.has(d.reverse) ||
      !dartIds.has(d.rotateNext) ||
      d.reverse === d.id
    )
      throw new RangeError('Invalid dart incidence');
    for (const [id, m] of [
      [d.edge, byEdge],
      [d.vertex, byVertex],
      [d.face, byFace],
    ] as const) {
      const v = m.get(id) ?? [];
      v.push(d.id);
      m.set(id, v);
    }
  }
  const inverseR = new Map<string, string>();
  for (const d of darts) {
    const l = dartMap.get(d.reverse)!,
      rot = dartMap.get(d.rotateNext)!;
    if (
      l.reverse !== d.id ||
      l.edge !== d.edge ||
      rot.vertex !== d.vertex ||
      inverseR.has(d.rotateNext)
    )
      throw new RangeError('Invalid reversal or rotation permutation');
    inverseR.set(d.rotateNext, d.id);
  }
  for (const ids of byEdge.values())
    if (ids.length !== 2) throw new RangeError('Each physical edge must own exactly two darts');
  function singleCycle(ids: string[], next: (v: string) => string) {
    const set = new Set(ids),
      seen = new Set<string>();
    let v = ids[0]!;
    while (!seen.has(v)) {
      charge();
      if (!set.has(v)) throw new RangeError('Dart cycle leaves declared locus');
      seen.add(v);
      v = next(v);
    }
    if (v !== ids[0] || seen.size !== set.size)
      throw new RangeError('Declared locus is not a single dart cycle');
  }
  for (const ids of byVertex.values()) singleCycle(ids, (id) => dartMap.get(id)!.rotateNext);
  for (const ids of byFace.values())
    singleCycle(ids, (id) => inverseR.get(dartMap.get(id)!.reverse)!);
  const transition = new Map<string, Map<string, string>>();
  for (const t of r.transitions) {
    if (
      !txt(t.generator) ||
      transition.has(t.generator) ||
      typeof t.reflection !== 'boolean' ||
      t.images.length !== r.quadrilaterals.length ||
      unique(t.images, 'transition image').size !== quadrilaterals.size ||
      t.images.some((s) => !quadrilaterals.has(s))
    )
      throw new RangeError('Invalid quadrilateral transition permutation');
    const m = new Map(r.quadrilaterals.map((q, i) => [q, t.images[i]!]));
    if (t.reflection && r.quadrilaterals.some((q) => m.get(m.get(q)!) !== q))
      throw new RangeError('Reflection generator is not involutive');
    transition.set(t.generator, m);
  }
  const positions = new Map<string, TilePosition>();
  let xParity: number | null = null;
  for (const p of r.positions) {
    const pauli: unknown = p.pauli,
      dart = dartMap.get(p.referenceDart),
      k = posKey(p.quadrilateral, p.i, p.j, p.pauli);
    if (
      !quadrilaterals.has(p.quadrilateral) ||
      !int(p.i, 0, r.gridSize) ||
      !int(p.j, 0, r.gridSize) ||
      (pauli !== 'X' && pauli !== 'Z') ||
      positions.has(k) ||
      !dart ||
      p.locus !== (pauli === 'X' ? dart.vertex : dart.face)
    )
      throw new RangeError('Invalid or duplicate tile reference position');
    const parity = (p.i + p.j) % 2;
    const impliedX = p.pauli === 'X' ? parity : 1 - parity;
    if (xParity === null) xParity = impliedX;
    else if (impliedX !== xParity)
      throw new RangeError('Inconsistent Pauli parity in local tile chart');
    positions.set(k, p);
  }
  const edges = [...byEdge.keys()].sort(cmp),
    edgeIndex = new Map(edges.map((e, i) => [e, i]));
  const tiles = new Map<string, (typeof r.tiles)[number]>();
  for (const tile of r.tiles) {
    const pauli: unknown = tile.pauli;
    if (
      !txt(tile.id) ||
      tiles.has(tile.id) ||
      (pauli !== 'X' && pauli !== 'Z') ||
      !arr(tile.terms) ||
      tile.terms.length > 512
    )
      throw new RangeError('Invalid tile polynomial');
    for (const term of tile.terms) {
      if (
        !int(term.x, -256, 256) ||
        !int(term.y, -256, 256) ||
        !arr(term.groupWord) ||
        term.groupWord.length > 128 ||
        !arr(term.operators) ||
        term.operators.length > 128 ||
        term.groupWord.some((t) => !transition.has(t))
      )
        throw new RangeError('Invalid tile position factor');
      for (const op of term.operators) {
        const kind: unknown = op.kind;
        if (kind !== 'reverse' && kind !== 'rotate') throw new RangeError('Unknown dart operator');
        if (op.kind === 'rotate' && !int(op.steps, -4096, 4096))
          throw new RangeError('Invalid rotation exponent');
      }
    }
    tiles.set(tile.id, tile);
  }
  const byLocus = new Map<string, { pauli: 'X' | 'Z'; locus: string; mask: bigint }>();
  const placementKeys = new Set<string>();
  for (const p of r.placements) {
    const k = posKey(p.quadrilateral, p.i, p.j, p.pauli),
      start = positions.get(k),
      tile = tiles.get(p.tileId);
    if (!start || tile?.pauli !== p.pauli || placementKeys.has(k))
      throw new RangeError('Invalid or duplicate tile placement');
    placementKeys.add(k);
    let mask = 0n;
    for (const t of tile.terms) {
      charge();
      let q = p.quadrilateral;
      for (const letter of t.groupWord) {
        charge();
        q = transition.get(letter)!.get(q)!;
      }
      const target = positions.get(posKey(q, p.i + t.x - t.y, p.j + t.x + t.y, p.pauli));
      if (!target) throw new RangeError('Tile term outside declared local coordinate map');
      let dart = target.referenceDart;
      for (let i = t.operators.length - 1; i >= 0; i--) {
        const op = t.operators[i]!;
        if (op.kind === 'reverse') {
          charge();
          dart = dartMap.get(dart)!.reverse;
        } else {
          const degree = byVertex.get(dartMap.get(dart)!.vertex)!.length;
          let steps = op.steps % degree;
          while (steps > 0) {
            charge();
            dart = dartMap.get(dart)!.rotateNext;
            steps--;
          }
          while (steps < 0) {
            charge();
            dart = inverseR.get(dart)!;
            steps++;
          }
        }
      }
      mask ^= 1n << BigInt(edgeIndex.get(dartMap.get(dart)!.edge)!);
    }
    const locus = locusKey(p.pauli, start.locus),
      existing = byLocus.get(locus);
    if (existing && existing.mask !== mask)
      throw new RangeError('Periodic alias has inconsistent stabilizer support');
    byLocus.set(locus, { pauli: p.pauli, locus: start.locus, mask });
  }
  for (const v of byVertex.keys())
    if (!byLocus.has(locusKey('X', v)))
      throw new RangeError('Missing X stabilizer placement at vertex');
  for (const f of byFace.keys())
    if (!byLocus.has(locusKey('Z', f)))
      throw new RangeError('Missing Z stabilizer placement at face');
  const rows = [...byLocus.values()].sort((a, b) => cmp(a.locus, b.locus));
  const X = rows.filter((r) => r.pauli === 'X'),
    Z = rows.filter((r) => r.pauli === 'Z');
  for (const x of X)
    for (const z of Z) {
      charge();
      if (oddParity(x.mask & z.mask))
        throw new RangeError('Tile stabilizers do not commute after quotient identifications');
    }
  const rankX = gf2Rank(X.map((r) => r.mask)),
    rankZ = gf2Rank(Z.map((r) => r.mask));
  return {
    geometryDigest: sha({
      geometryId: r.geometryId,
      darts,
      quadrilaterals: [...r.quadrilaterals],
      transitions: r.transitions,
      gridSize: r.gridSize,
      positions: r.positions,
    }),
    codeDigest: sha({
      edges,
      X: X.map((r) => [r.locus, r.mask.toString()]),
      Z: Z.map((r) => [r.locus, r.mask.toString()]),
    }),
    work,
    dataQubits: edges,
    xChecks: X.map((r) => binaryMaskToRow(r.mask, edges.length)),
    zChecks: Z.map((r) => binaryMaskToRow(r.mask, edges.length)),
    xLoci: X.map((r) => r.locus),
    zLoci: Z.map((r) => r.locus),
    n: edges.length,
    rankX,
    rankZ,
    logicalQubits: edges.length - rankX - rankZ,
    maximumOriginalCheckWeight: rows.reduce((m, r) => Math.max(m, count(r.mask)), 0),
    scope:
      'declared-finite-dart-geometry-css-tile-construction-not-distance-or-hyperbolic-lattice-reconstruction' as const,
  };
}
