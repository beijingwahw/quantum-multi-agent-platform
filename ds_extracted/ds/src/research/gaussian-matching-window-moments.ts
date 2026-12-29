import {
  boundedComplexRational,
  serializeSignedRational as ser,
  type SignedRational as R,
} from './bounded-complex-rational.js';
import type { EffectiveHamiltonianRational as Rational } from './quasidegenerate-effective-hamiltonian.js';

export type GaussianMatchingKind = 'permanent' | 'hafnian';
export interface GaussianMatchingOverlapRequest {
  readonly kind: GaussianMatchingKind;
  readonly firstPairs: number;
  readonly secondPairs: number;
  /** Common rows (permanent) or common vertices (hafnian). */
  readonly overlap: number;
  readonly columnOverlap?: number;
}
export interface GaussianMatchingWindowRequest {
  readonly kind: GaussianMatchingKind;
  /** n rows/columns for bipartite or 2n vertices for the general graph. */
  readonly spinsPerGroup: number;
  readonly weights: ReadonlyArray<{ readonly pairs: number; readonly weight: Rational }>;
  /** Relative threshold θ, with 0≤θ<1. */
  readonly thresholdFraction: Rational;
  readonly maxIntegerBits?: number;
}
const factorials: bigint[] = [1n],
  pairingCounts: bigint[] = [1n];
for (let n = 1; n <= 256; n++) factorials.push(factorials[n - 1]! * BigInt(n));
for (let n = 1; n <= 128; n++) pairingCounts.push(pairingCounts[n - 1]! * BigInt(2 * n - 1));
const factorial = (n: number) => factorials[n]!;
function falling(n: number, k: number) {
  return factorial(n) / factorial(n - k);
}
function choose(n: number, k: number) {
  if (k < 0 || k > n) return 0n;
  return factorial(n) / (factorial(k) * factorial(n - k));
}
const pairings = (n: number) => pairingCounts[n]!;
const meanOne = (kind: GaussianMatchingKind, m: number) =>
  kind === 'permanent' ? factorial(m) : pairings(m);
const isCount = (x: number, lo: number, hi: number) =>
  Number.isSafeInteger(x) && x >= lo && x <= hi;
function overlapCov(kind: GaussianMatchingKind, m: number, l: number, j: number, k: number) {
  let v = 0n;
  if (kind === 'permanent') {
    for (let s = 1; s <= Math.min(j, k); s++)
      v += BigInt(s + 1) * falling(j, s) * falling(k, s) * factorial(m - s) * factorial(l - s);
  } else {
    for (let s = 1; s <= Math.floor(j / 2); s++)
      v += falling(j, 2 * s) * pairings(m - s) * pairings(l - s);
  }
  return v;
}
/** Wick pairings generalize equal-size formulas (237),(253) of
 * arXiv:2612.40968v1 to two potentially unequal sizes. */
export function gaussianMatchingOverlapMoment(o: GaussianMatchingOverlapRequest) {
  const { kind, firstPairs: m, secondPairs: l, overlap: j } = o,
    k = o.columnOverlap ?? -1;
  if (
    !['permanent', 'hafnian'].includes(kind) ||
    !isCount(m, 0, 128) ||
    !isCount(l, 0, 128) ||
    !isCount(j, 0, (kind === 'permanent' ? 1 : 2) * Math.min(m, l)) ||
    (kind === 'permanent' ? !isCount(k, 0, Math.min(m, l)) : o.columnOverlap !== undefined)
  )
    throw new RangeError('Invalid Gaussian matching overlap context');
  const a = meanOne(kind, m),
    b = meanOne(kind, l),
    cov = overlapCov(kind, m, l, j, k);
  return {
    kind,
    firstPairs: m,
    secondPairs: l,
    overlap: j,
    ...(kind === 'permanent' ? { columnOverlap: k } : {}),
    firstSquaredMean: a.toString(),
    secondSquaredMean: b.toString(),
    crossSquaredMoment: (a * b + cov).toString(),
    covariance: cov.toString(),
    iidRealUnitGaussianEntriesRequired: true as const,
  };
}
/** Full covariance of a weighted window of squared matching sums. The
 * diagonal-only variance is retained as an explicit inaccurate independence
 * control, not used to claim the concentration probability. All counts are
 * exact integer Vandermonde reductions; no enumeration of exponentially many
 * submatrices is needed. */
export function certifyGaussianMatchingWindowMoments(o: GaussianMatchingWindowRequest) {
  const { kind, spinsPerGroup: n } = o;
  if (
    !['permanent', 'hafnian'].includes(kind) ||
    !isCount(n, 1, 128) ||
    o.weights.length < 1 ||
    o.weights.length > Math.min(32, n + 1)
  )
    throw new RangeError('Invalid Gaussian matching window context');
  const A = boundedComplexRational(o.maxIntegerBits ?? 4096),
    { f, add, sub, mul } = A,
    z = f(0n),
    one = f(1n);
  const parse = (x: Rational) =>
    A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  const cmp = (a: R, b: R) => a.n * b.d - b.n * a.d;
  const div = (a: R, b: R) => {
    if (b.n <= 0n) throw new RangeError('Positive Gaussian window mean required');
    return f(a.n * b.d, a.d * b.n);
  };
  const threshold = parse(o.thresholdFraction);
  if (threshold.n < 0n || threshold.n >= threshold.d)
    throw new RangeError('Invalid Gaussian window relative threshold');
  const seen = new Set<number>();
  const entries = o.weights
    .map((x) => {
      if (!isCount(x.pairs, 0, n) || seen.has(x.pairs))
        throw new RangeError('Invalid Gaussian window size census');
      seen.add(x.pairs);
      const weight = parse(x.weight);
      if (weight.n < 0n) throw new RangeError('Negative Gaussian window weight');
      const count = kind === 'permanent' ? choose(n, x.pairs) ** 2n : choose(2 * n, 2 * x.pairs);
      return { m: x.pairs, weight, count, mean: count * meanOne(kind, x.pairs) };
    })
    .sort((a, b) => a.m - b.m);
  const covariance = (m: number, l: number) => {
    let v = 0n;
    if (kind === 'permanent') {
      const count = choose(n, m) ** 2n;
      for (let s = 1; s <= Math.min(m, l); s++) {
        const overlapWeighted = falling(m, s) * choose(n - s, l - s);
        v += BigInt(s + 1) * factorial(m - s) * factorial(l - s) * overlapWeighted ** 2n;
      }
      return count * v;
    }
    const count = choose(2 * n, 2 * m);
    for (let s = 1; s <= Math.min(m, l); s++)
      v +=
        falling(2 * m, 2 * s) *
        choose(2 * n - 2 * s, 2 * l - 2 * s) *
        pairings(m - s) *
        pairings(l - s);
    return count * v;
  };
  const mean = entries.reduce((a, e) => add(a, mul(e.weight, f(e.mean))), z);
  if (mean.n <= 0n) throw new RangeError('Positive Gaussian window mean required');
  let variance = z,
    independent = z;
  const cov = entries.map((a, i) =>
    entries.map((b, j) => {
      const c = covariance(a.m, b.m);
      if (c !== covariance(b.m, a.m)) throw new Error('Gaussian covariance symmetry failed');
      const weighted = mul(mul(a.weight, b.weight), f(c));
      variance = add(variance, weighted);
      if (i === j) independent = add(independent, weighted);
      return c.toString();
    }),
  );
  const relative = div(variance, mul(mean, mean)),
    relativeThreshold = sub(one, threshold),
    d2 = mul(relativeThreshold, relativeThreshold),
    paley = div(d2, add(one, relative)),
    cantelli = div(d2, add(d2, relative));
  return {
    kind,
    spinsPerGroup: n,
    entries: entries.map((e) => ({
      pairs: e.m,
      weight: ser(e.weight),
      submatrices: e.count.toString(),
      squaredMatchingSumMean: e.mean.toString(),
    })),
    covariance: cov,
    weightedMean: ser(mean),
    weightedVariance: ser(variance),
    diagonalOnlyIndependenceVariance: ser(independent),
    crossSizeCovarianceContribution: ser(sub(variance, independent)),
    relativeVariance: ser(relative),
    thresholdFraction: ser(threshold),
    paleyZygmundLower: ser(paley),
    cantelliLower: ser(cantelli),
    certifiedProxyAboveThresholdProbabilityLower: ser(
      cmp(paley, cantelli) >= 0n ? paley : cantelli,
    ),
    iidRealUnitGaussianEntriesRequired: true as const,
    ensembleVerified: false as const,
    matchingProxyOnly: true as const,
    actualQuantumOutputWindowCertified: false as const,
    hardnessClaimAllowed: false as const,
  };
}
