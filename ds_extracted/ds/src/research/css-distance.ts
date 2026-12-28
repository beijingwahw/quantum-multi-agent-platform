import { createHash } from 'node:crypto';
import { parseBinaryRow, oddParity, binaryMaskToRow } from './binary-linear.js';
export interface CssDistanceRequest {
  readonly qubits: number;
  readonly xChecks: readonly string[];
  readonly zChecks: readonly string[];
  readonly maxWeight: number;
  readonly maxCombinationsPerDirection: number;
  readonly maxHalfRecords: number;
  /** Optional verified qubit permutations preserving BOTH CSS row spaces. */
  readonly automorphisms?: ReadonlyArray<readonly number[]>;
  /** Optional weight-preserving bijection exchanging both CSS row spaces. */
  readonly xzDualityPermutation?: readonly number[];
  readonly upperWitnessX?: string;
  readonly upperWitnessZ?: string;
  /** Optional deterministic information-set heuristic for verified upper witnesses only. */
  readonly upperSearch?: {
    readonly trials: number;
    readonly seed: number;
    readonly maxWork: number;
  };
}
const int = (v: number, l: number, h: number) => Number.isSafeInteger(v) && v >= l && v <= h;
const arr = (x: unknown): boolean => Array.isArray(x);
const count = (v: bigint) => {
  let c = 0;
  while (v !== 0n) {
    v &= v - 1n;
    c++;
  }
  return c;
};
function insert(span: Map<number, bigint>, x: bigint): boolean {
  while (x) {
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
function inSpan(span: Map<number, bigint>, x: bigint) {
  while (x) {
    const i = x.toString(2).length - 1,
      p = span.get(i);
    if (p === undefined) return false;
    x ^= p;
  }
  return true;
}
function rref(rows: readonly bigint[]) {
  const p = new Map<number, bigint>();
  for (const r of rows) insert(p, r);
  const keys = [...p.keys()].sort((a, b) => a - b);
  for (const i of keys)
    for (const j of keys)
      if (j > i && (p.get(j)! & (1n << BigInt(i))) !== 0n) p.set(j, p.get(j)! ^ p.get(i)!);
  return new Map(keys.map((i) => [i, p.get(i)!]));
}
function kernel(rows: readonly bigint[], n: number) {
  const piv = rref(rows),
    basis: bigint[] = [];
  for (let i = 0; i < n; i++)
    if (!piv.has(i)) {
      let v = 1n << BigInt(i);
      for (const [j, r] of piv) if (oddParity(r & v)) v |= 1n << BigInt(j);
      if (rows.some((r) => oddParity(r & v))) throw new Error('Binary kernel witness failed');
      basis.push(v);
    }
  return basis;
}
function logicalBasis(checks: readonly bigint[], stabilizers: Map<number, bigint>, n: number) {
  const span = new Map(stabilizers),
    out: bigint[] = [];
  for (const v of kernel(checks, n)) if (insert(span, v)) out.push(v);
  return out;
}
type Half = { mask: bigint; logical: bigint };
class DistanceBudget extends Error {
  readonly kind: 'combinations' | 'half-records';
  constructor(k: 'combinations' | 'half-records') {
    super(k);
    this.kind = k;
  }
}
/** Exact bounded CSS distance search, motivated by arXiv:2612.40289v1
 * Appendix C.1's low-weight logical operator guided design. Every candidate
 * is checked in the opposite-check kernel and outside same-type stabilizer
 * row space. Meet-in-the-middle combines equal syndromes with DIFFERENT
 * logical characters; keeping two distinct characters per syndrome is
 * enough to detect any nontrivial logical pair. Optional verified code
 * automorphisms reduce search to one support anchor per orbit. Budget
 * exhaustion only reports previously complete weight layers as proved.
 */
export function certifyCssDistance(r: CssDistanceRequest) {
  const n = r.qubits;
  if (
    !int(n, 1, 1024) ||
    !arr(r.xChecks) ||
    !arr(r.zChecks) ||
    r.xChecks.length > 2048 ||
    r.zChecks.length > 2048 ||
    !int(r.maxWeight, 1, Math.min(n, 20)) ||
    !int(r.maxCombinationsPerDirection, 1, 10_000_000) ||
    !int(r.maxHalfRecords, 1, 800_000) ||
    (r.automorphisms?.length ?? 0) > 64
  )
    throw new RangeError('Invalid bounded CSS distance request');
  if (
    r.upperSearch &&
    (!int(r.upperSearch.trials, 1, 2000) ||
      !int(r.upperSearch.seed, 0, 0xffffffff) ||
      !int(r.upperSearch.maxWork, 1, 100_000_000))
  )
    throw new RangeError('Invalid upper-witness search budget');
  const X = rref(Array.from(r.xChecks, (v) => parseBinaryRow(v, n, 'CSS X'))),
    Z = rref(Array.from(r.zChecks, (v) => parseBinaryRow(v, n, 'CSS Z')));
  const xs = [...X.values()],
    zs = [...Z.values()];
  for (const x of xs)
    for (const z of zs)
      if (oddParity(x & z)) throw new RangeError('Noncommuting CSS distance checks');
  const k = n - xs.length - zs.length;
  if (k < 0) throw new Error('Invalid CSS dimensions');
  const LX = logicalBasis(zs, X, n),
    LZ = logicalBasis(xs, Z, n);
  if (LX.length !== k || LZ.length !== k) throw new Error('Invalid logical quotient dimensions');
  const pairing = LX.map((x) =>
    LZ.reduce((m, z, i) => m | (oddParity(x & z) ? 1n << BigInt(i) : 0n), 0n),
  );
  if (rref(pairing).size !== k) throw new Error('Logical quotient pairing is singular');
  const parent = Array.from({ length: n }, (_, i) => i);
  function root(i: number): number {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  }
  function permute(x: bigint, p: readonly number[]) {
    let v = 0n;
    for (let i = 0; i < n; i++) if ((x & (1n << BigInt(i))) !== 0n) v |= 1n << BigInt(p[i]!);
    return v;
  }
  for (const p of r.automorphisms ?? []) {
    if (
      !arr(p) ||
      p.length !== n ||
      Array.from(p).some((v) => !int(v, 0, n - 1)) ||
      new Set(p).size !== n
    )
      throw new RangeError('Invalid automorphism permutation');
    if (xs.some((x) => !inSpan(X, permute(x, p))) || zs.some((z) => !inSpan(Z, permute(z, p))))
      throw new RangeError('Permutation does not preserve both CSS row spaces');
    for (let i = 0; i < n; i++) parent[root(i)] = root(p[i]!);
  }
  const duality = r.xzDualityPermutation;
  let inverseDuality: number[] | undefined;
  if (duality !== undefined) {
    if (
      !arr(duality) ||
      duality.length !== n ||
      Array.from(duality).some((v) => !int(v, 0, n - 1)) ||
      new Set(duality).size !== n
    )
      throw new RangeError('Invalid X-Z duality permutation');
    if (
      X.size !== Z.size ||
      xs.some((x) => !inSpan(Z, permute(x, duality))) ||
      zs.some((z) => !inSpan(X, permute(z, duality)))
    )
      throw new RangeError('Permutation does not exchange both CSS row spaces');
    inverseDuality = new Array<number>(n);
    duality.forEach((v, i) => {
      inverseDuality![v] = i;
    });
  }
  const orbits = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const j = root(i),
      a = orbits.get(j) ?? [];
    a.push(i);
    orbits.set(j, a);
  }
  const anchors = orbits.size < n ? [...orbits.values()].map((v) => v[0]!) : [-1];
  function direction(
    same: Map<number, bigint>,
    opposite: readonly bigint[],
    logical: readonly bigint[],
    upperBasis: readonly bigint[],
    provided: string | undefined,
  ) {
    if (k === 0) {
      if (provided !== undefined)
        throw new RangeError('Stabilizer state has no nontrivial logical witness');
      return {
        status: 'no-logical-qubits' as const,
        lowerBound: null,
        upperBound: null,
        exactDistance: null,
        witness: null,
        completedThrough: 0,
        combinations: 0,
        peakHalfRecords: 0,
        budgetReason: null,
        upperSearch: null,
      };
    }
    const valid = (x: bigint) =>
      x !== 0n && !opposite.some((z) => oddParity(x & z)) && !inSpan(same, x);
    let witness = [...upperBasis].sort((a, b) => count(a) - count(b))[0]!;
    if (provided !== undefined) {
      const w = parseBinaryRow(provided, n, 'logical witness');
      if (!valid(w))
        throw new RangeError('Supplied logical witness is trivial or has nonzero syndrome');
      if (count(w) < count(witness)) witness = w;
    }
    let upperTrials = 0,
      upperWork = 0,
      upperBudgetExhausted = false;
    if (r.upperSearch) {
      const cfg = r.upperSearch;
      let rng = (cfg.seed + (same === X ? 0 : 0x9e3779b9)) >>> 0;
      const random = () => {
        rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
        return rng;
      };
      function chargeUpper() {
        if (upperWork >= cfg.maxWork) throw new DistanceBudget('combinations');
        upperWork++;
      }
      try {
        for (let trial = 0; trial < cfg.trials; trial++) {
          const order = Array.from({ length: n }, (_, i) => i);
          for (let i = n - 1; i > 0; i--) {
            const j = random() % (i + 1);
            [order[i], order[j]] = [order[j]!, order[i]!];
          }
          // Information-set elimination with a random pivot order. Keep the
          // original coordinates; row operations preserve the full kernel.
          const rows = [...opposite],
            pivots: number[] = [],
            pivotSet = new Set<number>();
          let rank = 0;
          for (const i of order) {
            const bit = 1n << BigInt(i);
            let j = rank;
            while (j < rows.length) {
              chargeUpper();
              if ((rows[j]! & bit) !== 0n) break;
              j++;
            }
            if (j === rows.length) continue;
            [rows[rank], rows[j]] = [rows[j]!, rows[rank]!];
            for (let q = 0; q < rows.length; q++) {
              chargeUpper();
              if (q !== rank && (rows[q]! & bit) !== 0n) rows[q] = rows[q]! ^ rows[rank]!;
            }
            pivots.push(i);
            pivotSet.add(i);
            rank++;
            if (rank === rows.length) break;
          }
          let candidate = witness,
            bestWeight = count(witness);
          for (const i of order)
            if (!pivotSet.has(i)) {
              const bit = 1n << BigInt(i);
              let v = bit;
              for (const [j, p] of pivots.entries()) {
                chargeUpper();
                if ((rows[j]! & bit) !== 0n) v |= 1n << BigInt(p);
              }
              const w = count(v);
              if (w < bestWeight && valid(v)) {
                candidate = v;
                bestWeight = w;
              }
            }
          // Greedy stabilizer coset reduction never changes the logical class.
          // It may improve a found representative but is never used as a lower bound.
          let improved = true;
          while (improved) {
            improved = false;
            for (const v of same.values()) {
              chargeUpper();
              const q = candidate ^ v,
                w = count(q);
              if (w < bestWeight) {
                candidate = q;
                bestWeight = w;
                improved = true;
              }
            }
          }
          if (bestWeight < count(witness)) {
            if (!valid(candidate)) throw new Error('Heuristic upper witness left logical coset');
            witness = candidate;
          }
          upperTrials++;
        }
      } catch (e) {
        if (!(e instanceof DistanceBudget)) throw e;
        upperBudgetExhausted = true;
      }
    }
    const syndrome = Array.from({ length: n }, (_, j) =>
      opposite.reduce((s, z, i) => s | ((z & (1n << BigInt(j))) !== 0n ? 1n << BigInt(i) : 0n), 0n),
    );
    const character = Array.from({ length: n }, (_, j) =>
      logical.reduce((s, z, i) => s | ((z & (1n << BigInt(j))) !== 0n ? 1n << BigInt(i) : 0n), 0n),
    );
    let combinations = 0,
      peakHalfRecords = 0,
      completedThrough = 0,
      budgetReason: null | 'combinations' | 'half-records' = null;
    function enumerate(
      indices: number[],
      w: number,
      visit: (mask: bigint, syn: bigint, lg: bigint) => boolean,
    ) {
      function walk(start: number, left: number, mask: bigint, syn: bigint, lg: bigint): boolean {
        if (left === 0) {
          if (combinations >= r.maxCombinationsPerDirection)
            throw new DistanceBudget('combinations');
          combinations++;
          return visit(mask, syn, lg);
        }
        for (let i = start; i <= indices.length - left; i++) {
          const j = indices[i]!;
          if (
            walk(i + 1, left - 1, mask | (1n << BigInt(j)), syn ^ syndrome[j]!, lg ^ character[j]!)
          )
            return true;
        }
        return false;
      }
      return walk(0, w, 0n, 0n, 0n);
    }
    outer: for (let w = 1; w <= Math.min(r.maxWeight, count(witness) - 1); w++) {
      try {
        for (const anchor of anchors) {
          const indices = Array.from({ length: n }, (_, j) => j).filter((j) => j !== anchor);
          const prefix = anchor < 0 ? 0n : 1n << BigInt(anchor),
            prefixS = anchor < 0 ? 0n : syndrome[anchor]!,
            prefixL = anchor < 0 ? 0n : character[anchor]!;
          const remaining = w - (anchor < 0 ? 0 : 1),
            a = Math.floor(remaining / 2),
            b = remaining - a;
          const table = new Map<bigint, Half[]>();
          let records = 0;
          enumerate(indices, a, (mask, syn, lg) => {
            const key = syn ^ prefixS,
              character = lg ^ prefixL;
            const row = table.get(key) ?? [];
            if (row.length < 2 && !row.some((x) => x.logical === character)) {
              if (records >= r.maxHalfRecords) throw new DistanceBudget('half-records');
              row.push({ mask: mask | prefix, logical: character });
              table.set(key, row);
              records++;
              peakHalfRecords = Math.max(peakHalfRecords, records);
            }
            return false;
          });
          const found = enumerate(indices, b, (mask, syn, lg) => {
            const match = table.get(syn)?.find((x) => x.logical !== lg);
            if (!match) return false;
            const q = match.mask ^ mask;
            if (count(q) < w || count(q) > w || !valid(q))
              throw new Error('Meet-in-middle logical witness contradicts completed weight layers');
            witness = q;
            return true;
          });
          if (found) {
            completedThrough = w - 1;
            break outer;
          }
        }
        completedThrough = w;
      } catch (e) {
        if (!(e instanceof DistanceBudget)) throw e;
        budgetReason = e.kind;
        break;
      }
    }
    if (!valid(witness)) throw new Error('Invalid final distance witness');
    const upperBound = count(witness),
      lowerBound = Math.min(completedThrough + 1, upperBound),
      exact = lowerBound === upperBound;
    return {
      status: exact
        ? ('exact' as const)
        : budgetReason
          ? ('budget-exceeded' as const)
          : ('bounded' as const),
      lowerBound,
      upperBound,
      exactDistance: exact ? upperBound : null,
      witness: binaryMaskToRow(witness, n),
      completedThrough,
      combinations,
      peakHalfRecords,
      budgetReason,
      upperSearch: { trials: upperTrials, work: upperWork, budgetExhausted: upperBudgetExhausted },
    };
  }
  let upperX = r.upperWitnessX;
  if (inverseDuality && r.upperWitnessZ !== undefined) {
    const wz = parseBinaryRow(r.upperWitnessZ, n, 'logical Z witness');
    if (k === 0 || wz === 0n || xs.some((v) => oddParity(v & wz)) || inSpan(Z, wz))
      throw new RangeError('Supplied logical Z witness is trivial or has nonzero syndrome');
    const mapped = permute(wz, inverseDuality);
    if (upperX !== undefined) {
      const wx = parseBinaryRow(upperX, n, 'logical X witness');
      if (wx === 0n || zs.some((v) => oddParity(v & wx)) || inSpan(X, wx))
        throw new RangeError('Supplied logical X witness is trivial or has nonzero syndrome');
      if (count(mapped) < count(wx)) upperX = binaryMaskToRow(mapped, n);
    } else upperX = binaryMaskToRow(mapped, n);
  }
  const x = direction(X, zs, LZ, LX, upperX);
  let z: typeof x;
  if (duality && k > 0) {
    const mapped = permute(parseBinaryRow(x.witness!, n, 'logical X witness'), duality);
    if (
      mapped === 0n ||
      xs.some((v) => oddParity(v & mapped)) ||
      inSpan(Z, mapped) ||
      count(mapped) !== x.upperBound
    )
      throw new Error('Duality-mapped logical Z witness failed verification');
    // No second enumeration: same code distance follows from verified bijection.
    // Do not misrepresent X's actual work as performed by Z.
    z = {
      ...x,
      witness: binaryMaskToRow(mapped, n),
      combinations: 0,
      peakHalfRecords: 0,
      upperSearch: { trials: 0, work: 0, budgetExhausted: false },
    };
  } else z = direction(Z, xs, LX, LZ, r.upperWitnessZ);
  const lower = k === 0 ? null : Math.min(x.lowerBound!, z.lowerBound!),
    upper = k === 0 ? null : Math.min(x.upperBound!, z.upperBound!);
  return {
    codeDigest: createHash('sha256')
      .update(JSON.stringify({ n, x: xs.map((v) => v.toString()), z: zs.map((v) => v.toString()) }))
      .digest('hex'),
    n,
    k,
    verifiedAutomorphisms: r.automorphisms?.length ?? 0,
    verifiedXzDuality:
      duality === undefined
        ? null
        : {
            permutation: [...duality],
            proof: 'exchange-both-row-spaces' as const,
            zDistanceDerivedFromX: k > 0,
          },
    orbitAnchors: anchors[0] === -1 ? null : anchors,
    orbitCount: orbits.size,
    x,
    z,
    distanceLower: lower,
    distanceUpper: upper,
    exactDistance: lower !== null && lower === upper ? lower : null,
    scope: 'exact-bounded-css-logical-distance-not-circuit-level-threshold' as const,
  };
}
