import { createHash } from 'node:crypto';
import { parseBinaryRow, gf2Rank, oddParity, binaryMaskToRow } from './binary-linear.js';
export interface CssModuleCode {
  readonly dataQubits: readonly string[];
  readonly xChecks: readonly string[];
  readonly zChecks: readonly string[];
  readonly modules: ReadonlyArray<{ readonly id: string; readonly qubits: readonly string[] }>;
}
export interface CssModuleErasureRequest extends CssModuleCode {
  readonly erasures: ReadonlyArray<{ readonly id: string; readonly moduleIds: readonly string[] }>;
  readonly maxSearchModules: number;
  readonly maxSubsets: number;
  readonly maxSearchRankWork: number;
}
const int = (v: number, l: number, h: number) => Number.isSafeInteger(v) && v >= l && v <= h;
const text = (v: string) => typeof v === 'string' && v.trim().length > 0 && v.length <= 256;
const arr = (v: unknown): boolean => Array.isArray(v);
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const sha = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
function labels(v: readonly string[], name: string) {
  if (!arr(v) || Array.from(v).some((x) => !text(x)) || new Set(v).size !== v.length)
    throw new RangeError('Invalid duplicate ' + name);
  return new Set(v);
}
function insert(span: Map<number, bigint>, x: bigint): boolean {
  while (x !== 0n) {
    const i = x.toString(2).length - 1,
      p = span.get(i);
    if (p === undefined) {
      span.set(i, x);
      return true;
    }
    x ^= p;
  }
  return false;
}
function reduced(rows: readonly bigint[]) {
  const span = new Map<number, bigint>();
  for (const v of rows) insert(span, v);
  const order = [...span.keys()].sort((a, b) => a - b);
  for (const i of order)
    for (const j of order)
      if (j > i && (span.get(j)! & (1n << BigInt(i))) !== 0n)
        span.set(j, span.get(j)! ^ span.get(i)!);
  return new Map(order.map((i) => [i, span.get(i)!]));
}
function nullspace(rows: readonly bigint[], n: number) {
  const pivots = reduced(rows),
    out: bigint[] = [];
  for (let i = 0; i < n; i++)
    if (!pivots.has(i)) {
      let v = 1n << BigInt(i);
      for (const [j, r] of pivots) if (oddParity(r & v)) v |= 1n << BigInt(j);
      if (rows.some((r) => oddParity(r & v))) throw new Error('Invalid CSS nullspace witness');
      out.push(v);
    }
  return out;
}
const count = (x: bigint) => {
  let c = 0;
  while (x !== 0n) {
    x &= x - 1n;
    c++;
  }
  return c;
};
/** arXiv:2612.40289v1 Appendix C.2/C.3. Exact CSS code, finest common
 * direct-sum components from canonical row bases, and known whole-module
 * erasure correctability. This is ideal recovery of declared erasures;
 * no circuit-level noise thresholds or unverified code distance claims. */
export function evaluateCssModuleErasures(r: CssModuleErasureRequest) {
  const n = r.dataQubits.length,
    qubits = labels(r.dataQubits, 'data qubit');
  if (
    !int(n, 1, 1024) ||
    !arr(r.xChecks) ||
    !arr(r.zChecks) ||
    r.xChecks.length > 2048 ||
    r.zChecks.length > 2048 ||
    !arr(r.modules) ||
    !int(r.modules.length, 1, 128) ||
    !arr(r.erasures) ||
    r.erasures.length > 256 ||
    !int(r.maxSearchModules, 0, r.modules.length) ||
    !int(r.maxSubsets, 1, 100000) ||
    !int(r.maxSearchRankWork, 1, 50_000_000)
  )
    throw new RangeError('Invalid bounded CSS module code');
  const rawX = Array.from(r.xChecks, (row) => parseBinaryRow(row, n, 'CSS X')),
    rawZ = Array.from(r.zChecks, (row) => parseBinaryRow(row, n, 'CSS Z'));
  const bx = reduced(rawX),
    bz = reduced(rawZ),
    X = [...bx.values()],
    Z = [...bz.values()];
  for (const x of X)
    for (const z of Z) if (oddParity(x & z)) throw new RangeError('Noncommuting CSS checks');
  const k = n - X.length - Z.length;
  if (k < 0) throw new Error('CSS rank exceeds data dimension');
  const index = new Map(r.dataQubits.map((id, i) => [id, i])),
    moduleMasks = new Map<string, bigint>(),
    assigned = new Set<string>();
  for (const m of r.modules) {
    if (!text(m.id) || moduleMasks.has(m.id) || m.qubits.length === 0)
      throw new RangeError('Invalid duplicate module');
    let mask = 0n;
    for (const q of labels(m.qubits, 'module qubit')) {
      const i = index.get(q);
      if (i === undefined || assigned.has(q))
        throw new RangeError('Invalid partition of data qubits');
      assigned.add(q);
      mask |= 1n << BigInt(i);
    }
    moduleMasks.set(m.id, mask);
  }
  if (assigned.size !== qubits.size)
    throw new RangeError('Module partition must cover every data qubit');
  const moduleIds = [...moduleMasks.keys()].sort(cmp);
  const codeDigest = sha({
    dataQubits: r.dataQubits,
    xBasis: X.map((v) => v.toString()),
    zBasis: Z.map((v) => v.toString()),
  });
  const layoutDigest = sha({
    codeDigest,
    modules: moduleIds.map((id) => [id, moduleMasks.get(id)!.toString()]),
  });
  // Canonical RREF commutes with any direct-sum partition of coordinate
  // columns. Thus joining the supports of the canonical bases (not raw
  // generators) gives the finest joint X/Z row-space decomposition.
  const parent = Array.from({ length: n }, (_, i) => i);
  function root(i: number): number {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  }
  for (const row of [...X, ...Z]) {
    const indices: number[] = [];
    for (let i = 0; i < n; i++) if ((row & (1n << BigInt(i))) !== 0n) indices.push(i);
    if (indices.length) for (const i of indices.slice(1)) parent[root(i)] = root(indices[0]!);
  }
  const comps = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const p = root(i),
      list = comps.get(p) ?? [];
    list.push(i);
    comps.set(p, list);
  }
  const components = [...comps.values()]
    .sort((a, b) => a[0]! - b[0]!)
    .map((indices) => {
      const mask = indices.reduce((v, i) => v | (1n << BigInt(i)), 0n),
        rankX = gf2Rank(X.map((x) => x & mask)),
        rankZ = gf2Rank(Z.map((z) => z & mask));
      return {
        qubits: indices.map((i) => r.dataQubits[i]!),
        rankX,
        rankZ,
        logicalQubits: indices.length - rankX - rankZ,
      };
    });
  if (components.reduce((sum, c) => sum + c.logicalQubits, 0) !== k)
    throw new Error('CSS component rank mismatch');
  let searchRankWork = 0;
  class RankBudgetExceeded extends Error {}
  function boundedRank(rows: readonly bigint[]) {
    const span = new Map<number, bigint>();
    for (let x of rows) {
      if (searchRankWork >= r.maxSearchRankWork) throw new RankBudgetExceeded();
      searchRankWork++;
      while (x !== 0n) {
        if (searchRankWork >= r.maxSearchRankWork) throw new RankBudgetExceeded();
        searchRankWork++;
        const bit = x.toString(2).length - 1,
          p = span.get(bit);
        if (p === undefined) {
          span.set(bit, x);
          break;
        }
        x ^= p;
      }
    }
    return span.size;
  }
  function rankLoss(mask: bigint, ranker: (rows: readonly bigint[]) => number = gf2Rank) {
    const size = count(mask);
    const logicalX =
      size - ranker(Z.map((z) => z & mask)) - X.length + ranker(X.map((x) => x & ~mask));
    const logicalZ =
      size - ranker(X.map((x) => x & mask)) - Z.length + ranker(Z.map((z) => z & ~mask));
    if (logicalX < 0 || logicalZ < 0 || logicalX > k || logicalZ > k)
      throw new Error('Invalid CSS erasure logical dimension');
    return { size, logicalX, logicalZ, correctable: logicalX === 0 && logicalZ === 0 };
  }
  function witnesses(
    mask: bigint,
    same: readonly bigint[],
    opposite: readonly bigint[],
    expected: number,
  ) {
    const indices = Array.from({ length: n }, (_, i) => i).filter(
      (i) => (mask & (1n << BigInt(i))) !== 0n,
    );
    const restrict = (v: bigint) =>
      indices.reduce((s, i, j) => s | (((v >> BigInt(i)) & 1n) << BigInt(j)), 0n);
    const lift = (v: bigint) =>
      indices.reduce((s, i, j) => s | (((v >> BigInt(j)) & 1n) << BigInt(i)), 0n);
    const span = reduced(same),
      out: bigint[] = [];
    for (const v of nullspace(opposite.map(restrict), indices.length)) {
      const q = lift(v);
      if (insert(span, q)) out.push(q);
    }
    if (out.length !== expected) throw new Error('CSS quotient witness dimension mismatch');
    return out;
  }
  function maskOf(ids: readonly string[]) {
    let mask = 0n;
    for (const id of labels(ids, 'erased module')) {
      const m = moduleMasks.get(id);
      if (m === undefined) throw new RangeError('Unknown erased module');
      mask |= m;
    }
    return mask;
  }
  function describe(id: string, ids: readonly string[], mask: bigint) {
    const loss = rankLoss(mask),
      wx = witnesses(mask, X, Z, loss.logicalX),
      wz = witnesses(mask, Z, X, loss.logicalZ);
    // Pairing rank counts symplectic pairs within the supported logical
    // algebra. The remaining operators may commute; total dimension is not
    // the number of lost logical qubits.
    const pairing = wx.map((x) =>
      wz.reduce((s, z, i) => s | (oddParity(x & z) ? 1n << BigInt(i) : 0n), 0n),
    );
    const pairs = gf2Rank(pairing);
    return {
      id,
      moduleIds: [...ids].sort(cmp),
      ...loss,
      erasedQubits: r.dataQubits.filter((_, i) => (mask & (1n << BigInt(i))) !== 0n),
      logicalXWitnesses: wx.map((x) => binaryMaskToRow(x, n)),
      logicalZWitnesses: wz.map((z) => binaryMaskToRow(z, n)),
      supportedAnticommutingPairs: pairs,
      supportedCommutingCenterDimension: loss.logicalX + loss.logicalZ - 2 * pairs,
    };
  }
  const seen = new Set<string>();
  const erasures = r.erasures.map((e) => {
    if (!text(e.id) || seen.has(e.id)) throw new RangeError('Invalid duplicate erasure ID');
    seen.add(e.id);
    return describe(e.id, e.moduleIds, maskOf(e.moduleIds));
  });
  // Unequal module extension of the Singleton bound: if every t modules
  // correctable, erase two disjoint t-sets consisting of the 2t largest
  // modules in the entropy proof, so k<=n-sum(2t largest sizes).
  const sizes = moduleIds.map((id) => count(moduleMasks.get(id)!)).sort((a, b) => b - a);
  let singletonToleranceUpper = k === 0 ? moduleIds.length : 0;
  if (k > 0)
    for (let t = 1; 2 * t <= sizes.length; t++)
      if (k <= n - sizes.slice(0, 2 * t).reduce((s, v) => s + v, 0)) singletonToleranceUpper = t;
  const uniform = sizes.every((s) => s === sizes[0]);
  let saturationObstruction: null | {
    t: number;
    type: 'X' | 'Z';
    stabilizer: string;
    moduleSpan: number;
    requiredSpan: number;
  } = null;
  if (
    k > 0 &&
    uniform &&
    singletonToleranceUpper > 0 &&
    k === n - 2 * singletonToleranceUpper * sizes[0]!
  ) {
    const t = singletonToleranceUpper,
      req = moduleIds.length - t + 1;
    for (const [type, rows] of [
      ['X', rawX],
      ['Z', rawZ],
    ] as const)
      for (const row of rows)
        if (row !== 0n) {
          const span = moduleIds.filter((id) => (row & moduleMasks.get(id)!) !== 0n).length;
          if (span < req && !saturationObstruction)
            saturationObstruction = {
              t,
              type,
              stabilizer: binaryMaskToRow(row, n),
              moduleSpan: span,
              requiredSpan: req,
            };
        }
  }
  const universalToleranceUpper = saturationObstruction
    ? singletonToleranceUpper - 1
    : singletonToleranceUpper;
  let searched = 0,
    verifiedTolerance = 0,
    first: null | ReturnType<typeof describe> = null,
    exhausted = false,
    budgetReason: null | 'subsets' | 'rank-work' = null;
  const stopped = (): boolean => first !== null || exhausted;
  let selected: string[] = [];
  function enumerate(start: number, left: number, mask: bigint) {
    if (stopped()) return;
    if (left === 0) {
      if (searched >= r.maxSubsets) {
        exhausted = true;
        budgetReason = 'subsets';
        return;
      }
      try {
        const loss = rankLoss(mask, boundedRank);
        searched++;
        if (!loss.correctable) first = describe('first-uncorrectable', selected, mask);
      } catch (e) {
        if (!(e instanceof RankBudgetExceeded)) throw e;
        exhausted = true;
        budgetReason = 'rank-work';
      }
      return;
    }
    for (let i = start; i <= moduleIds.length - left; i++) {
      selected.push(moduleIds[i]!);
      enumerate(i + 1, left - 1, mask | moduleMasks.get(moduleIds[i]!)!);
      selected.pop();
      if (stopped()) return;
    }
  }
  if (k === 0) verifiedTolerance = moduleIds.length;
  else
    for (let t = 1; t <= r.maxSearchModules; t++) {
      selected = [];
      enumerate(0, t, 0n);
      if (stopped()) break;
      verifiedTolerance = t;
    }
  if (verifiedTolerance > universalToleranceUpper)
    throw new Error('Verified module tolerance contradicts Singleton bound');
  const firstWitness = first as ReturnType<typeof describe> | null;
  const exactModuleDistance = firstWitness
    ? firstWitness.moduleIds.length
    : k === 0
      ? null
      : verifiedTolerance === universalToleranceUpper
        ? verifiedTolerance + 1
        : null;
  return {
    codeDigest,
    layoutDigest,
    n,
    k,
    rankX: X.length,
    rankZ: Z.length,
    maximumOriginalCheckWeight: Math.max(0, ...rawX.map(count), ...rawZ.map(count)),
    components,
    erasures,
    moduleSearch: {
      searched,
      searchRankWork,
      budgetReason,
      verifiedTolerance,
      universalToleranceUpper,
      singletonToleranceUpper,
      saturationObstruction,
      firstUncorrectable: firstWitness,
      exactModuleDistance,
      budgetExhausted: exhausted,
    },
    scope:
      'ideal-known-module-erasure-css-logical-support-certificate-not-physical-distance-or-decoder-threshold' as const,
  };
}
