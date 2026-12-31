import { createHash } from 'node:crypto';
import { gf2Rank, oddParity, binaryMaskToRow } from './binary-linear.js';
export interface LaurentMonomial {
  readonly x: number;
  readonly y: number;
}
export interface TwistedBicycleRequest {
  readonly periodA: LaurentMonomial;
  readonly periodB: LaurentMonomial;
  readonly f: readonly LaurentMonomial[];
  readonly g: readonly LaurentMonomial[];
}
const int = (v: number) => Number.isSafeInteger(v) && Math.abs(v) <= 1_000_000;
const arr = (v: unknown): boolean => Array.isArray(v);
const abs = (v: bigint) => (v < 0n ? -v : v);
const mod = (v: bigint, d: bigint) => ((v % d) + d) % d;
type Cell = [bigint, bigint];
const key = (v: Cell) => v.map((x) => x.toString()).join(':');
const count = (v: bigint) => {
  let c = 0;
  while (v !== 0n) {
    v &= v - 1n;
    c++;
  }
  return c;
};
/** arXiv:2612.40289v1 Appendix A.2 and C.2. Compile a finite Laurent
 * polynomial pair on the exact quotient Z²/<periodA,periodB>. Adjugate
 * residues modulo |det| give a collision-free coset identity without
 * assuming rectangular or cyclic translations. Repeated terms cancel in
 * GF(2), including after boundary identifications. Z uses the antipode
 * and exchanged blocks, so commutation is checked rather than assumed.
 * Only n,k and original stabilizer weights are certified, not distance. */
export function buildTwistedBicycleCode(r: TwistedBicycleRequest) {
  const valid = (v: LaurentMonomial) => int(v.x) && int(v.y);
  if (
    !valid(r.periodA) ||
    !valid(r.periodB) ||
    !arr(r.f) ||
    !arr(r.g) ||
    r.f.length > 512 ||
    r.g.length > 512 ||
    Array.from(r.f).some((v) => !valid(v)) ||
    Array.from(r.g).some((v) => !valid(v))
  )
    throw new RangeError('Invalid bounded Laurent polynomial or period vector');
  const a = BigInt(r.periodA.x),
    b = BigInt(r.periodA.y),
    c = BigInt(r.periodB.x),
    d = BigInt(r.periodB.y),
    det = a * d - b * c,
    D = abs(det);
  if (D < 1n || D > 512n) throw new RangeError('Singular or oversized twisted period lattice');
  const residue = (x: bigint, y: bigint): Cell => [mod(d * x - c * y, D), mod(-b * x + a * y, D)];
  const shift = (v: Cell, w: Cell): Cell => [mod(v[0] + w[0], D), mod(v[1] + w[1], D)];
  const neg = (v: Cell): Cell => [mod(-v[0], D), mod(-v[1], D)];
  const dx = residue(1n, 0n),
    dy = residue(0n, 1n);
  const cells: Cell[] = [[0n, 0n]],
    known = new Set<string>(['0:0']);
  for (const current of cells)
    for (const step of [dx, dy]) {
      const next = shift(current, step),
        k = key(next);
      if (!known.has(k)) {
        known.add(k);
        cells.push(next);
        if (cells.length > Number(D))
          throw new Error('Twisted quotient enumeration exceeded determinant');
      }
    }
  if (cells.length !== Number(D)) throw new Error('Twisted quotient cardinality mismatch');
  cells.sort((u, v) =>
    u[0] < v[0] ? -1 : u[0] > v[0] ? 1 : u[1] < v[1] ? -1 : u[1] > v[1] ? 1 : 0,
  );
  const index = new Map(cells.map((v, i) => [key(v), i])),
    N = cells.length,
    n = 2 * N;
  function polynomial(terms: readonly LaurentMonomial[]) {
    const p = new Map<string, Cell>();
    for (const t of terms) {
      const v = residue(BigInt(t.x), BigInt(t.y)),
        k = key(v);
      if (p.has(k)) p.delete(k);
      else p.set(k, v);
    }
    return [...p.values()].sort((u, v) => index.get(key(u))! - index.get(key(v))!);
  }
  const f = polynomial(r.f),
    g = polynomial(r.g);
  function row(origin: Cell, left: Cell[], right: Cell[]) {
    let v = 0n;
    for (const t of left) v ^= 1n << BigInt(index.get(key(shift(origin, t)))!);
    for (const t of right) v ^= 1n << BigInt(N + index.get(key(shift(origin, t)))!);
    return v;
  }
  const X = cells.map((o) => row(o, f, g)),
    Z = cells.map((o) => row(o, g.map(neg), f.map(neg)));
  for (const x of X)
    for (const z of Z)
      if (oddParity(x & z)) throw new Error('Twisted bicycle commutation invariant violated');
  const rankX = gf2Rank(X),
    rankZ = gf2Rank(Z),
    logicalQubits = n - rankX - rankZ;
  const siteIds = ['f', 'g'].flatMap((block) => cells.map((v) => block + ':' + key(v)));
  const xChecks = X.map((v) => binaryMaskToRow(v, n)),
    zChecks = Z.map((v) => binaryMaskToRow(v, n));
  const translationGenerators = [dx, dy].map((step) => [
    ...cells.map((v) => index.get(key(shift(v, step)))!),
    ...cells.map((v) => N + index.get(key(shift(v, step)))!),
  ]);
  // Invert the quotient origin and swap blocks: (f,g) becomes (bar g,bar f).
  const xzDualityPermutation = [
    ...cells.map((v) => N + index.get(key(neg(v)))!),
    ...cells.map((v) => index.get(key(neg(v)))!),
  ];
  return {
    xzDualityPermutation,
    modelDigest: createHash('sha256')
      .update(
        JSON.stringify({
          periodA: r.periodA,
          periodB: r.periodB,
          cells: cells.map(key),
          f: f.map(key),
          g: g.map(key),
        }),
      )
      .digest('hex'),
    cells: cells.map((v) => ({ residueA: v[0].toString(), residueB: v[1].toString() })),
    translationGenerators,
    cellCount: N,
    dataQubits: siteIds,
    xChecks,
    zChecks,
    n,
    rankX,
    rankZ,
    logicalQubits,
    maxGeneratorWeight: Math.max(...X.map(count), ...Z.map(count)),
    normalizedMonomialCounts: { f: f.length, g: g.length },
    scope:
      'exact-twisted-quotient-css-construction-rank-not-distance-or-hardware-embedding' as const,
  };
}
