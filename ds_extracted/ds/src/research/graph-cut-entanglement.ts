import { parseBinaryRow, gf2Rank, oddParity, binaryMaskToRow } from './binary-linear.js';

/** Pure graph-state cut entanglement and the rank-one edit comparison
 * described in arXiv:2612.40278v1 supplement. A mixed graph-basis state is
 * not covered by this exact pure-state rank identity.
 */
export interface GraphCutRequest {
  readonly adjacency: readonly string[];
  readonly region: readonly number[];
  readonly toggleEdge?: readonly [number, number];
}
const isArray = (v: unknown): boolean => Array.isArray(v);
const bit = (i: number) => 1n << BigInt(i);
function parse(adjacency: readonly string[]) {
  if (!isArray(adjacency) || adjacency.length < 1 || adjacency.length > 256)
    throw new RangeError('Invalid graph cut model');
  const n = adjacency.length,
    g = Array.from(adjacency, (r) => parseBinaryRow(r, n, 'graph adjacency'));
  for (let i = 0; i < n; i++) {
    if ((g[i]! & bit(i)) !== 0n) throw new RangeError('Graph self-loop');
    for (let j = 0; j < i; j++)
      if (((g[i]! & bit(j)) !== 0n) !== ((g[j]! & bit(i)) !== 0n))
        throw new RangeError('Asymmetric graph adjacency');
  }
  return g;
}
function partition(g: bigint[], region: readonly number[]) {
  const n = g.length;
  if (
    !isArray(region) ||
    new Set(region).size !== region.length ||
    region.some((i) => !Number.isSafeInteger(i) || i < 0 || i >= n)
  )
    throw new RangeError('Invalid graph cut region');
  const left = [...region].sort((a, b) => a - b),
    right = Array.from({ length: n }, (_, i) => i).filter((i) => !left.includes(i));
  const rows = left.map((i) =>
    right.reduce((mask, j, k) => ((g[i]! & bit(j)) !== 0n ? mask | bit(k) : mask), 0n),
  );
  return { left, right, rows };
}
function solveBinary(rows: readonly bigint[], rhs: bigint, cols: number): bigint | null {
  const m = rows.map((r, i) => r | ((rhs & bit(i)) !== 0n ? bit(cols) : 0n)),
    pivots: number[] = [];
  for (let c = 0; c < cols; c++) {
    const pos = m.findIndex((r, i) => i >= pivots.length && (r & bit(c)) !== 0n);
    if (pos < 0) continue;
    const j = pivots.length;
    [m[j], m[pos]] = [m[pos]!, m[j]!];
    for (let i = 0; i < m.length; i++) if (i !== j && (m[i]! & bit(c)) !== 0n) m[i] = m[i]! ^ m[j];
    pivots.push(c);
  }
  if (m.some((r) => r === bit(cols))) return null;
  let solution = 0n;
  pivots.forEach((c, i) => {
    if ((m[i]! & bit(cols)) !== 0n) solution |= bit(c);
  });
  if (rows.some((r, i) => oddParity(r & solution) !== ((rhs & bit(i)) !== 0n)))
    throw new Error('GF2 linear witness contradiction');
  return solution;
}
function matchingCertificate(rows: readonly bigint[], right: number) {
  const parent = Array.from({ length: rows.length + right }, (_, i) => i);
  const root = (x: number) => {
    let j = x;
    while (parent[j] !== j) j = parent[j]!;
    while (parent[x] !== x) {
      const p = parent[x]!;
      parent[x] = j;
      x = p;
    }
    return j;
  };
  let forest = true,
    edges = 0;
  for (let i = 0; i < rows.length; i++)
    for (let j = 0; j < right; j++)
      if ((rows[i]! & bit(j)) !== 0n) {
        edges++;
        const a = root(i),
          b = root(rows.length + j);
        if (a === b) forest = false;
        else parent[a] = b;
      }
  const matched = new Array<number>(right).fill(-1);
  function augment(i: number, seen: Set<number>): boolean {
    for (let j = 0; j < right; j++)
      if ((rows[i]! & bit(j)) !== 0n && !seen.has(j)) {
        seen.add(j);
        if (matched[j] === -1 || augment(matched[j]!, seen)) {
          matched[j] = i;
          return true;
        }
      }
    return false;
  }
  for (let i = 0; i < rows.length; i++) augment(i, new Set());
  return {
    forest,
    edges,
    matching: matched.flatMap((i, j) => (i < 0 ? [] : [{ left: i, right: j }])),
  };
}
export function certifyGraphCutEntanglement(r: GraphCutRequest) {
  const g = parse(r.adjacency),
    { left, right, rows } = partition(g, r.region);
  const rank = gf2Rank(rows),
    matching = matchingCertificate(rows, right.length);
  if (rank > matching.matching.length || (matching.forest && rank !== matching.matching.length))
    throw new Error('Graph cut rank/matching contradiction');
  let edit: null | {
    edge: readonly [number, number];
    crosses: boolean;
    rankAfter: number;
    delta: number;
    case: string;
    columnWitness: string | null;
    rowWitness: string | null;
    pairing: number | null;
  } = null;
  if (r.toggleEdge !== undefined) {
    const [a, b] = r.toggleEdge;
    if (
      !Number.isSafeInteger(a) ||
      !Number.isSafeInteger(b) ||
      a < 0 ||
      b < 0 ||
      a >= g.length ||
      b >= g.length ||
      a === b
    )
      throw new RangeError('Invalid graph edge toggle');
    const i = left.includes(a) ? left.indexOf(a) : left.indexOf(b),
      j = right.includes(a) ? right.indexOf(a) : right.indexOf(b);
    if (i < 0 || j < 0) {
      edit = {
        edge: r.toggleEdge,
        crosses: false,
        rankAfter: rank,
        delta: 0,
        case: 'within-side-local-unitary',
        columnWitness: null,
        rowWitness: null,
        pairing: null,
      };
    } else {
      const transpose = Array.from({ length: right.length }, (_, c) =>
        rows.reduce((mask, row, k) => ((row & bit(c)) !== 0n ? mask | bit(k) : mask), 0n),
      );
      const col = solveBinary(rows, bit(i), right.length),
        row = solveBinary(transpose, bit(j), left.length);
      const pairing = col !== null && row !== null ? Number((col & bit(j)) !== 0n) : null;
      const delta = col === null && row === null ? 1 : pairing === 1 ? -1 : 0;
      const toggled = rows.map((p, k) => (k === i ? p ^ bit(j) : p));
      const rankAfter = gf2Rank(toggled);
      if (rankAfter !== rank + delta) throw new Error('Graph rank-one edit contradiction');
      edit = {
        edge: r.toggleEdge,
        crosses: true,
        rankAfter,
        delta,
        case:
          col === null && row === null
            ? 'both-outside'
            : col === null || row === null
              ? 'one-outside'
              : pairing === 1
                ? 'inside-pairing-one'
                : 'inside-pairing-zero',
        columnWitness: col === null ? null : binaryMaskToRow(col, right.length),
        rowWitness: row === null ? null : binaryMaskToRow(row, left.length),
        pairing,
      };
    }
  }
  return {
    region: left,
    complement: right,
    entanglementBits: rank,
    schmidtRank: bit(rank).toString(),
    purity: { numerator: '1', denominator: bit(rank).toString() },
    crossingEdges: matching.edges,
    crossingForest: matching.forest,
    maximumMatching: matching.matching.map((e) => ({
      left: left[e.left]!,
      right: right[e.right]!,
    })),
    edit,
    evidenceScope: 'pure-graph-state-cut' as const,
  };
}

/** Bounded exact balanced graph-state partition references. The graph edge
 * cut is a classical connectivity objective; the pure-state GF(2) rank
 * cut is an ebit lower bound for exact bipartite preparation from separable
 * local resources. Neither is a complete distributed runtime schedule.
 */
export function optimizeGraphStateCut(r: {
  readonly adjacency: readonly string[];
  readonly regionSize: number;
  readonly required?: readonly number[];
  readonly excluded?: readonly number[];
  readonly maxCandidates: number;
}) {
  const g = parse(r.adjacency),
    n = g.length,
    required = r.required ?? [],
    excluded = r.excluded ?? [];
  if (
    n > 24 ||
    !Number.isSafeInteger(r.regionSize) ||
    r.regionSize < 1 ||
    r.regionSize >= n ||
    !Number.isSafeInteger(r.maxCandidates) ||
    r.maxCandidates < 1 ||
    r.maxCandidates > 100000
  )
    throw new RangeError('Invalid bounded graph partition problem');
  partition(g, required);
  partition(g, excluded);
  if (required.some((i) => excluded.includes(i)))
    throw new RangeError('Conflicting required and excluded vertices');
  const free = Array.from({ length: n }, (_, i) => i).filter(
      (i) => !required.includes(i) && !excluded.includes(i),
    ),
    need = r.regionSize - required.length;
  if (need < 0 || need > free.length)
    throw new RangeError('Infeasible graph partition size constraints');
  const choose = (a: number, b: number) => {
    let out = 1n;
    for (let i = 1; i <= Math.min(b, a - b); i++) out = (out * BigInt(a - i + 1)) / BigInt(i);
    return out;
  };
  const total = choose(free.length, need);
  function* subsets(start = 0, prefix: number[] = []): Generator<number[]> {
    if (prefix.length === need) {
      yield prefix;
      return;
    }
    for (let j = start; j <= free.length - (need - prefix.length); j++)
      yield* subsets(j + 1, [...prefix, free[j]!]);
  }
  type Candidate = { region: number[]; rank: number; edges: number };
  let rankBest: Candidate | undefined,
    edgeBest: Candidate | undefined,
    examined = 0;
  const cap = Math.min(r.maxCandidates, Math.floor(10_000_000 / (n * n)));
  for (const s of subsets()) {
    if (examined >= cap) break;
    const { left, rows } = partition(g, [...required, ...s]);
    const rank = gf2Rank(rows);
    let edges = 0;
    for (const row of rows) for (let v = row; v !== 0n; v &= v - 1n) edges++;
    const candidate = { region: left, rank, edges };
    examined++;
    if (
      rankBest === undefined ||
      rank < rankBest.rank ||
      (rank === rankBest.rank && edges < rankBest.edges)
    )
      rankBest = candidate;
    if (
      edgeBest === undefined ||
      edges < edgeBest.edges ||
      (edges === edgeBest.edges && rank < edgeBest.rank)
    )
      edgeBest = candidate;
  }
  const complete = BigInt(examined) === total;
  return {
    status: complete ? ('proven-optimal' as const) : ('budget-exhausted' as const),
    examined,
    totalCandidates: total.toString(),
    rankBest,
    edgeBest,
    rankLowerBound: complete ? rankBest!.rank : 0,
    edgeLowerBound: complete ? edgeBest!.edges : 0,
    evidenceScope: 'pure-graph-state-balanced-partition' as const,
  };
}
