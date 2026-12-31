import { createHash } from 'node:crypto';
import { parseBinaryRow, oddParity, binaryMaskToRow } from './binary-linear.js';
const arr = (x: unknown): boolean => Array.isArray(x);
const int = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
const weight = (x: bigint) => {
  let w = 0;
  for (let v = x; v !== 0n; v &= v - 1n) w++;
  return w;
};
function insert(B: Map<number, bigint>, x: bigint) {
  while (x !== 0n) {
    const p = x.toString(2).length - 1,
      b = B.get(p);
    if (b === undefined) {
      B.set(p, x);
      return true;
    }
    x ^= b;
  }
  return false;
}
function kernel(rows: readonly bigint[], n: number) {
  const piv = new Map<number, bigint>();
  for (const row of rows) insert(piv, row);
  const keys = [...piv.keys()].sort((a, b) => a - b);
  for (const i of keys)
    for (const j of keys)
      if (j > i && (piv.get(j)! & (1n << BigInt(i))) !== 0n) piv.set(j, piv.get(j)! ^ piv.get(i)!);
  const out: bigint[] = [];
  for (let i = 0; i < n; i++)
    if (!piv.has(i)) {
      let v = 1n << BigInt(i);
      for (const [j, r] of piv) if (oddParity(r & v)) v |= 1n << BigInt(j);
      if (rows.some((r) => oddParity(r & v))) throw new Error('Triorthogonal dual basis invariant');
      out.push(v);
    }
  return out;
}
export interface TriorthogonalLengthRequest {
  readonly logicalQubits: number;
  readonly zDistanceLower: number;
  readonly maxHammingCandidates: number;
}
/** arXiv:2612.41005v1 Theorem 1 is monotone in the classical minimum
 * redundancy. Singleton, Griesmer and exact Hamming sphere volume give
 * independently valid lower bounds; this does not claim a classical code
 * achieving the lower bound exists. */
export function lowerBoundTriorthogonalLength(r: TriorthogonalLengthRequest) {
  const k = r.logicalQubits,
    d = r.zDistanceLower;
  if (!int(k, 1, 4096) || !int(d, 2, 256) || !int(r.maxHammingCandidates, 1, 65536))
    throw new RangeError('Invalid bounded triorthogonal lower-bound request');
  let g = 0,
    x = d;
  for (let i = 0; i < k; i++) {
    g += x;
    x = Math.ceil(x / 2);
  }
  const singleton = d - 1,
    griesmer = g - k;
  let red = Math.max(singleton, griesmer),
    work = 0,
    necessaryHammingPass = false;
  const t = Math.floor((d - 1) / 2);
  for (; work < r.maxHammingCandidates; work++) {
    const N = k + red,
      limit = 1n << BigInt(red);
    let bin = 1n,
      volume = 1n;
    for (let i = 1; i <= t && volume <= limit; i++) {
      bin = (bin * BigInt(N - i + 1)) / BigInt(i);
      volume += bin;
    }
    if (volume <= limit) {
      necessaryHammingPass = true;
      work++;
      break;
    }
    red++;
  }
  const newBound = 3 * k + 3 * red + d + ((red + d) % 2);
  const previous = Math.max(
    14,
    2 * k,
    2 * k + 3 * d - 4,
    6 * Math.ceil(k / 2) + 8,
    d >= 3 ? 3 * k + 2 * d + 6 : 0,
  );
  return {
    logicalQubits: k,
    zDistanceLower: d,
    redundancyLower: red,
    singletonRedundancyLower: singleton,
    griesmerRedundancyLower: griesmer,
    hammingCandidatesChecked: work,
    necessaryHammingPass,
    newLengthLower: newBound,
    previousLengthLower: previous,
    combinedLengthLower: Math.max(newBound, previous),
    scope: 'necessary-length-bound-not-code-construction-or-exact-classical-redundancy' as const,
  };
}
// GF(2^8), irreducible polynomial x^8+x^4+x^3+x+1.
// Specialization rank is only a lower bound on generic rational-function rank.
function mul(a: number, b: number) {
  let v = 0;
  for (let i = 0; i < 8; i++) {
    if (b & 1) v ^= a;
    b >>>= 1;
    a = ((a << 1) & 255) ^ (a & 128 ? 27 : 0);
  }
  return v;
}
function inv(x: number) {
  if (x === 0) throw new Error('Zero GF256 inverse');
  let a = x,
    e = 254,
    r = 1;
  while (e) {
    if (e & 1) r = mul(r, a);
    a = mul(a, a);
    e >>>= 1;
  }
  return r;
}
function fieldRank(matrix: number[][], cols: number) {
  let rank = 0;
  for (let j = 0; j < cols && rank < matrix.length; j++) {
    const p = matrix.findIndex((r, i) => i >= rank && r[j] !== 0);
    if (p < 0) continue;
    [matrix[p], matrix[rank]] = [matrix[rank]!, matrix[p]!];
    const row = matrix[rank]!,
      s = inv(row[j]!);
    for (let c = j; c < cols; c++) row[c] = mul(row[c]!, s);
    for (let i = rank + 1; i < matrix.length; i++) {
      const f = matrix[i]![j]!;
      if (f !== 0) for (let c = j; c < cols; c++) matrix[i]![c]! ^= mul(f, row[c]!);
    }
    rank++;
  }
  return rank;
}
export interface TriorthogonalMatrixRequest {
  readonly qubits: number;
  readonly rows: readonly string[];
  readonly maxWeight: number;
  readonly maxDistanceCombinations: number;
  readonly pairingTrials: number;
  readonly pairingSeed: number;
  readonly maxPairingWork: number;
}
/** Verify triorthogonal row parities and pair/triple overlaps. Search only
 * completed Z-weight layers for the distance lower bound, check a logical
 * witness, and specialize the paper's extended rational pairing to GF256.
 * A nonzero finite-field minor proves a lower bound on generic sigma; a
 * deficient specialization cannot prove generic rank deficiency. */
export function certifyTriorthogonalMatrix(r: TriorthogonalMatrixRequest) {
  const n = r.qubits;
  if (
    !int(n, 1, 1024) ||
    !arr(r.rows) ||
    r.rows.length < 1 ||
    r.rows.length > 256 ||
    !int(r.maxWeight, 1, Math.min(n, 20)) ||
    !int(r.maxDistanceCombinations, 1, 10_000_000) ||
    !int(r.pairingTrials, 0, 256) ||
    !int(r.pairingSeed, 0, 0xffffffff) ||
    !int(r.maxPairingWork, 1, 20_000_000)
  )
    throw new RangeError('Invalid bounded triorthogonal matrix request');
  const all = Array.from(r.rows, (v) => parseBinaryRow(v, n, 'triorthogonal'));
  if ((all.length * (all.length - 1) * (all.length - 2)) / 6 > 2_000_000)
    throw new RangeError('Triorthogonal triple work budget exceeded');
  for (let a = 0; a < all.length; a++)
    for (let b = a + 1; b < all.length; b++) {
      const pair = all[a]! & all[b]!;
      if (oddParity(pair))
        throw new RangeError('Nonorthogonal pair of distinct triorthogonal rows');
      for (let c = b + 1; c < all.length; c++)
        if (oddParity(pair & all[c]!))
          throw new RangeError('Odd triple intersection in triorthogonal rows');
    }
  const L = all.filter(oddParity),
    even = new Map<number, bigint>(),
    B: bigint[] = [];
  for (const row of all.filter((v) => !oddParity(v))) if (insert(even, row)) B.push(row);
  const k = L.length,
    h = B.length;
  if (k === 0) throw new RangeError('Triorthogonal code must have positive logical dimension');
  let witness = L.reduce((a, b) => (weight(a) <= weight(b) ? a : b)),
    upper = weight(witness);
  const Bcols = Array.from({ length: n }, (_, i) =>
    B.reduce((v, b, j) => v | (((b >> BigInt(i)) & 1n) << BigInt(j)), 0n),
  );
  const Lcols = Array.from({ length: n }, (_, i) =>
    L.reduce((v, b, j) => v | (((b >> BigInt(i)) & 1n) << BigInt(j)), 0n),
  );
  const distanceBudget = { checked: 0, exceeded: false };
  let completed = 0;
  for (let w = 1; w <= r.maxWeight && w < upper; w++) {
    const searchState: { found?: bigint } = {};
    const stopped = () => searchState.found !== undefined || distanceBudget.exceeded;
    function walk(
      start: number,
      remaining: number,
      syndrome: bigint,
      logical: bigint,
      mask: bigint,
    ) {
      if (stopped()) return;
      if (remaining === 0) {
        if (distanceBudget.checked >= r.maxDistanceCombinations) {
          distanceBudget.exceeded = true;
          return;
        }
        distanceBudget.checked++;
        if (syndrome === 0n && logical !== 0n) searchState.found = mask;
        return;
      }
      for (let i = start; i <= n - remaining && !stopped(); i++)
        walk(
          i + 1,
          remaining - 1,
          syndrome ^ Bcols[i]!,
          logical ^ Lcols[i]!,
          mask | (1n << BigInt(i)),
        );
    }
    walk(0, w, 0n, 0n, 0n);
    if (searchState.found !== undefined) {
      witness = searchState.found;
      upper = w;
      completed = w - 1;
      break;
    }
    if (distanceBudget.exceeded) break;
    completed = w;
  }
  const lower = Math.min(upper, completed + 1);
  if (B.some((b) => oddParity(b & witness)) || !L.some((l) => oddParity(l & witness)))
    throw new Error('Triorthogonal distance witness failed');
  const lengthBound =
    lower >= 2
      ? lowerBoundTriorthogonalLength({
          logicalQubits: k,
          zDistanceLower: lower,
          maxHammingCandidates: 65536,
        })
      : null;
  const Y = kernel([...B, ...L], n),
    zeroColumns = Bcols.filter((v) => v === 0n).length;
  let sigma = 0,
    pairingWork = 0,
    validSpecializations = 0,
    trials = 0,
    seed = r.pairingSeed;
  let specializationWitness: null | { coordinates: number[]; matrixDigest: string; rank: number } =
    null;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) & 255;
  };
  const estimate = n * h * (Y.length + 1) + h * h * Y.length;
  if (lower >= 2)
    for (; trials < r.pairingTrials; trials++) {
      if (pairingWork + estimate > r.maxPairingWork) break;
      pairingWork += estimate;
      const x = B.map(() => next());
      const invD: number[] = [];
      let valid = true;
      for (let i = 0; i < n; i++) {
        if (Bcols[i] === 0n) {
          invD.push(0);
          continue;
        }
        let d = 0;
        for (let j = 0; j < h; j++) if ((Bcols[i]! & (1n << BigInt(j))) !== 0n) d ^= x[j]!;
        if (d === 0) {
          valid = false;
          break;
        }
        invD.push(inv(d));
      }
      if (!valid) continue;
      validSpecializations++;
      const M = B.map((b) =>
        Y.map((y) => {
          let sum = 0;
          for (let i = 0; i < n; i++) if ((((b & y) >> BigInt(i)) & 1n) !== 0n) sum ^= invD[i]!;
          return sum;
        }),
      );
      const matrixDigest = createHash('sha256').update(JSON.stringify(M)).digest('hex');
      const rank = fieldRank(M, Y.length);
      if (specializationWitness === null || rank > sigma) {
        sigma = rank;
        specializationWitness = { coordinates: x, matrixDigest, rank };
      }
    }
  const pairingBound = lower >= 2 ? 3 * k + 2 * h + 2 * sigma : null;
  if (lengthBound && Math.max(lengthBound.combinedLengthLower, pairingBound!) > n)
    throw new Error(
      'Certified triorthogonal length contradicts supplied matrix; inspect theorem hypotheses',
    );
  return {
    matrixDigest: createHash('sha256').update(JSON.stringify(r.rows)).digest('hex'),
    requestDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    qubits: n,
    logicalQubits: k,
    independentEvenChecks: h,
    zeroCheckColumns: zeroColumns,
    distanceZ: {
      lowerBound: lower,
      upperBound: upper,
      exactDistance: lower === upper ? upper : null,
      witness: binaryMaskToRow(witness, n),
      completedWeight: completed,
      checked: distanceBudget.checked,
      budgetExceeded: distanceBudget.exceeded,
    },
    lengthBound,
    pairing: {
      genericSigmaLower: sigma,
      validSpecializations,
      trials,
      workUnits: pairingWork,
      fieldPolynomial: '0x11b',
      specializationWitness,
      rankScope: 'lower-bound-by-GF256-specialization-not-exact-rational-rank' as const,
    },
    pairingLengthLower: pairingBound,
    combinedVerifiedLengthLower:
      lengthBound === null ? null : Math.max(lengthBound.combinedLengthLower, pairingBound!),
    scope: 'triorthogonal-distance-and-necessary-length-not-distillation-threshold' as const,
  };
}
