import { parseBinaryRow, gf2Rank, oddParity } from './binary-linear.js';
import { verifyCssXzDualityPermutation } from './css-dual-sector-distance-proof.js';
export interface CssXzDualitySearchRequest {
  readonly qubits: number;
  readonly xChecks: readonly string[];
  readonly zChecks: readonly string[];
  readonly maximumSearchNodes: number;
  readonly maximumRankWork: number;
}
/** Small exact-coordinate search for an exchange permutation. Candidate
 * profiles use invariant zero/equal column relations; every positive
 * witness is verified independently and no unproved negative is admitted. */
export function searchCssXzDualityPermutation(input: CssXzDualitySearchRequest) {
  const r = structuredClone(input),
    n = r.qubits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(n, 1, 16) ||
    r.xChecks.length > 128 ||
    r.zChecks.length > 128 ||
    !safe(r.maximumSearchNodes, 1, 1000000) ||
    !safe(r.maximumRankWork, 1, 100000000)
  )
    throw new RangeError('Invalid bounded CSS duality search');
  const X = r.xChecks.map((x) => parseBinaryRow(x, n, 'X check')),
    Z = r.zChecks.map((z) => parseBinaryRow(z, n, 'Z check'));
  if (X.some((x) => Z.some((z) => oddParity(x & z))))
    throw new RangeError('Noncommuting CSS duality search');
  const rx = gf2Rank(X),
    rz = gf2Rank(Z);
  if (n - rx - rz <= 0) throw new RangeError('CSS duality search requires logical qubits');
  const scope = 'bounded-positive-XZ-duality-witness-search-not-global-nonexistence-proof' as const;
  if (rx !== rz)
    return {
      status: 'css-xz-duality-witness-not-found' as const,
      nodes: 0,
      rankWork: 0,
      scope,
      certificate: null,
    };
  const signature = (rows: readonly string[], q: number) => rows.map((x) => x[q]!).join('');
  const sx = Array.from({ length: n }, (_, i) => signature(r.xChecks, i)),
    sz = Array.from({ length: n }, (_, i) => signature(r.zChecks, i));
  const profile = (columns: readonly string[], i: number) => [
    !columns[i]!.includes('1'),
    columns.filter((s) => s === columns[i]).length,
  ];
  const edges = Array.from({ length: n }, (_, q) =>
    Array.from({ length: n }, (_, i) => i).filter(
      (i) =>
        JSON.stringify([profile(sx, q), profile(sz, q)]) ===
        JSON.stringify([profile(sz, i), profile(sx, i)]),
    ),
  );
  const order = Array.from({ length: n }, (_, i) => i).sort(
    (a, b) => edges[a]!.length - edges[b]!.length || a - b,
  );
  const assigned = Array<number>(n).fill(-1),
    used = new Set<number>();
  const permute = (v: bigint) =>
    assigned.reduce((s, q, i) => ((v & (1n << BigInt(i))) !== 0n ? s | (1n << BigInt(q)) : s), 0n);
  const leafWork = n * (1 + X.length * (Z.length + 1) + Z.length * (X.length + 1));
  let nodes = 0,
    rankWork = 0;
  const state = { withheld: false };
  function search(depth: number): boolean {
    if (depth === n) {
      if (rankWork + leafWork > r.maximumRankWork) {
        state.withheld = true;
        return false;
      }
      rankWork += leafWork;
      return (
        X.every((x) => gf2Rank([...Z, permute(x)]) === rz) &&
        Z.every((z) => gf2Rank([...X, permute(z)]) === rx)
      );
    }
    const q = order[depth]!;
    for (const target of edges[q]!) {
      if (used.has(target)) continue;
      if (nodes === r.maximumSearchNodes) {
        state.withheld = true;
        return false;
      }
      nodes++;
      if (
        assigned.some(
          (v, i) =>
            v >= 0 &&
            ((sx[q] === sx[i]) !== (sz[target] === sz[v]) ||
              (sz[q] === sz[i]) !== (sx[target] === sx[v])),
        )
      )
        continue;
      assigned[q] = target;
      used.add(target);
      if (search(depth + 1)) return true;
      assigned[q] = -1;
      used.delete(target);
      if (state.withheld) return false;
    }
    return false;
  }
  if (!search(0))
    return {
      status: state.withheld
        ? ('css-xz-duality-search-withheld' as const)
        : ('css-xz-duality-witness-not-found' as const),
      nodes,
      rankWork,
      scope,
      certificate: null,
    };
  const verified = verifyCssXzDualityPermutation(r, assigned);
  return {
    status: 'verified-css-xz-duality-witness-found' as const,
    nodes,
    rankWork,
    scope,
    certificate: { permutation: [...assigned], verified, hardwareExecuted: false as const },
  };
}
