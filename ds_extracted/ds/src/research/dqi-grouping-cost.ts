import { createHash } from 'node:crypto';
import { parseBinaryRow, binaryMaskToRow, oddParity, gf2Rank } from './binary-linear.js';
const int = (v: number, l: number, h: number) => Number.isSafeInteger(v) && v >= l && v <= h;
const arr = (x: unknown): boolean => Array.isArray(x);
function f(n: bigint, d: bigint) {
  let a = n < 0n ? -n : n,
    b = d;
  while (b !== 0n) [a, b] = [b, a % b];
  return { numerator: (n / a).toString(), denominator: (d / a).toString() };
}
function add(m: Map<bigint, bigint>, k: bigint, v: bigint) {
  const sum = (m.get(k) ?? 0n) + v;
  if (sum === 0n) m.delete(k);
  else m.set(k, sum);
}
export interface DqiGroupingCostRequest {
  readonly coordinates: number;
  readonly diagonalConstant: number;
  readonly parities: ReadonlyArray<{ readonly support: string; readonly coefficient: number }>;
  readonly polynomial: readonly number[];
  readonly maxArithmeticWork: number;
  readonly maxTerms: number;
  /** Declared same-target compilation costs; no automatic hardware claim. */
  readonly projectedGatesPerAttempt: number;
  readonly groupedGatesPerCopy: number;
}
/** arXiv:2612.40258v1 Sec. 5–6: exact sparse expansion in formal independent
 * signs (z_j²=1), then group by the GF2 image. Distinguish coherent cancellation
 * from merely counting collisions. Plus-projecting the t-rank retained bits
 * gives exact acceptance; a uniquely decodable support does NOT itself
 * supply an efficient reversible circuit. */
export function planDqiGroupingCost(r: DqiGroupingCostRequest) {
  if (
    !int(r.coordinates, 1, 128) ||
    !int(r.diagonalConstant, -1000000, 1000000) ||
    !arr(r.parities) ||
    r.parities.length < 1 ||
    r.parities.length > 128 ||
    !arr(r.polynomial) ||
    r.polynomial.length < 1 ||
    r.polynomial.length > 9 ||
    Array.from(r.polynomial).some((v) => !int(v, -1000000, 1000000)) ||
    !int(r.maxArithmeticWork, 1, 5_000_000) ||
    !int(r.maxTerms, 1, 262144) ||
    !int(r.projectedGatesPerAttempt, 0, Number.MAX_SAFE_INTEGER) ||
    !int(r.groupedGatesPerCopy, 0, Number.MAX_SAFE_INTEGER)
  )
    throw new RangeError('Invalid bounded DQI grouping model');
  const M = Array.from(r.parities, (p) => {
    if (!int(p.coefficient, -1000000, 1000000) || p.coefficient === 0)
      throw new RangeError('Invalid parity coefficient');
    const m = parseBinaryRow(p.support, r.coordinates, 'DQI diagonal parity');
    if (m === 0n) throw new RangeError('Nonconstant parity must have nonzero support');
    return m;
  });
  const t = M.length,
    rank = gf2Rank(M),
    kernel = t - rank,
    coefficients = r.parities.map((p) => BigInt(p.coefficient)),
    degree = r.polynomial.length - 1;
  let raw = new Map<bigint, bigint>(),
    work = 0;
  for (let i = degree; i >= 0; i--) {
    const next = new Map<bigint, bigint>();
    for (const [y, a] of raw) {
      work += t + 1;
      if (work > r.maxArithmeticWork)
        throw new RangeError('DQI polynomial expansion work exhausted');
      add(next, y, a * BigInt(r.diagonalConstant));
      for (let j = 0; j < t; j++) add(next, y ^ (1n << BigInt(j)), a * coefficients[j]!);
    }
    add(next, 0n, BigInt(r.polynomial[i]!));
    if (next.size > r.maxTerms) throw new RangeError('DQI formal polynomial term budget exceeded');
    raw = next;
  }
  const grouped = new Map<bigint, bigint>(),
    fiber = new Map<bigint, number>();
  let rawNorm = 0n;
  for (const [y, v] of raw) {
    work += t + 1;
    if (work > r.maxArithmeticWork) throw new RangeError('DQI grouping work exhausted');
    let k = 0n,
      w = 0;
    for (let i = 0; i < t; i++)
      if (((y >> BigInt(i)) & 1n) !== 0n) {
        k ^= M[i]!;
        w++;
      }
    if (w > degree) throw new Error('Formal polynomial degree invariant');
    rawNorm += v * v;
    add(grouped, k, v);
    fiber.set(k, (fiber.get(k) ?? 0) + 1);
  }
  if (rawNorm === 0n) throw new RangeError('Formal polynomial has zero norm');
  const groupedNorm = [...grouped.values()].reduce((s, v) => s + v * v, 0n),
    den = (1n << BigInt(kernel)) * rawNorm;
  if (groupedNorm > den) throw new Error('DQI projection Cauchy invariant');
  let maxFiber = 0;
  for (const n of fiber.values()) maxFiber = Math.max(maxFiber, n);
  let combinatorial = 1n,
    bin = 1n;
  for (let i = 1; i <= Math.min(degree, t); i++) {
    bin = (bin * BigInt(t - i + 1)) / BigInt(i);
    combinatorial += bin;
  }
  const maxGrouped = combinatorial < 1n << BigInt(rank) ? combinatorial : 1n << BigInt(rank);
  if (BigInt(grouped.size) > maxGrouped || BigInt(maxFiber) > 1n << BigInt(kernel))
    throw new Error('DQI support bound invariant');
  let checkedLabels = 0;
  if (
    r.coordinates <= 10 &&
    2 ** r.coordinates * (t + grouped.size + degree + 1) <= r.maxArithmeticWork - work
  ) {
    for (let x = 0; x < 2 ** r.coordinates; x++) {
      work += t + grouped.size + degree + 1;
      const label = BigInt(x);
      const diagonal = M.reduce(
        (sum, m, j) => sum + (oddParity(label & m) ? -coefficients[j]! : coefficients[j]!),
        BigInt(r.diagonalConstant),
      );
      let expected = 0n;
      for (let i = degree; i >= 0; i--) expected = expected * diagonal + BigInt(r.polynomial[i]!);
      let actual = 0n;
      for (const [k, v] of grouped) actual += oddParity(k & label) ? -v : v;
      if (actual !== expected) throw new Error('DQI grouped-state polynomial replay failed');
      checkedLabels++;
    }
  }
  const projectionCost =
    groupedNorm === 0n ? null : f(BigInt(r.projectedGatesPerAttempt) * den, groupedNorm);
  const winner =
    groupedNorm === 0n
      ? ('no-nonzero-target' as const)
      : BigInt(r.projectedGatesPerAttempt) * den < BigInt(r.groupedGatesPerCopy) * groupedNorm
        ? ('projected-dqi' as const)
        : ('direct-grouping' as const);
  return {
    modelDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    formalTerms: raw.size,
    groupedTerms: grouped.size,
    rank,
    kernelDimension: kernel,
    degree,
    rawNormSquared: rawNorm.toString(),
    groupedNormSquared: groupedNorm.toString(),
    maxFiberSize: maxFiber,
    uniquePreimageOnActualSupport: maxFiber === 1,
    groupedTermCombinatorialUpper: maxGrouped.toString(),
    projectionAcceptance: f(groupedNorm, den),
    projectionAcceptanceFiberUpper: f(BigInt(maxFiber), 1n << BigInt(kernel)),
    projectedExpectedGatesPerCopy: projectionCost,
    directGatesPerCopy: groupedNorm === 0n ? null : r.groupedGatesPerCopy,
    winner,
    completeLabelReplayCount: checkedLabels,
    workUnits: work,
    groupedAmplitudes: [...grouped].map(([k, a]) => ({
      parity: binaryMaskToRow(k, r.coordinates),
      coefficient: a.toString(),
    })),
    scope:
      'exact-affine-polynomial-plus-projection-and-declared-gate-costs-not-reversible-decoder-or-hardware-advantage' as const,
  };
}
