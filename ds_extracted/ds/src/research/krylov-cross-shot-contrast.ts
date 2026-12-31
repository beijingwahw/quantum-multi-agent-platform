import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRationalInput,
  type SignedRational,
} from './bounded-complex-rational.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
type Fraction = { readonly numerator: number | string; readonly denominator: number | string };
type Shots = { readonly plus: number; readonly minus: number; readonly halfWidth: Fraction };
export interface KrylovCrossShotContrastRequest {
  readonly assumptions: 'predeclared-fixed-coefficients-iid-binary-hadamard-cohorts';
  readonly leftCoefficients: readonly GaussianRationalInput[];
  readonly rightCoefficients: readonly GaussianRationalInput[];
  readonly alphaA: Fraction;
  readonly alphaB: Fraction;
  readonly failureProbability: { readonly numerator: string; readonly denominator: string };
  readonly cohorts: ReadonlyArray<{
    readonly row: number;
    readonly column: number;
    readonly cohortId: string;
    readonly x: Shots;
    readonly y: Shots;
  }>;
  readonly maxRationalBits: number;
}
/** Eq. (25) of the two-subspace preprint: unnormalized cross moments use
 * known alpha_A alpha_B, never division by a preparation amplitude. Exact
 * union-Chebyshev intervals propagate through a fixed polynomial contrast;
 * this is not full Ritz/spectral error certification or shot optimality. */
export function auditKrylovCrossShotContrast(r: KrylovCrossShotContrastRequest) {
  const assumptions: unknown = r.assumptions;
  const m = r.leftCoefficients.length,
    n = r.rightCoefficients.length;
  if (
    assumptions !== 'predeclared-fixed-coefficients-iid-binary-hadamard-cohorts' ||
    m < 1 ||
    n < 1 ||
    m > 32 ||
    n > 32 ||
    r.cohorts.length !== m * n
  )
    throw new RangeError('Invalid bounded fixed cross-Krylov shot plan');
  const a = boundedComplexRational(r.maxRationalBits),
    zero = a.f(0n),
    one = a.f(1n),
    minusOne = a.f(-1n);
  const parse = (x: Fraction) =>
    a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  const alphaA = parse(r.alphaA),
    alphaB = parse(r.alphaB);
  if (alphaA.n <= 0n || alphaB.n <= 0n)
    throw new RangeError('Block-encoding normalization must be positive');
  const alpha = a.mul(alphaA, alphaB),
    delta = parseExactProbabilityFraction(
      r.failureProbability.numerator,
      r.failureProbability.denominator,
      r.maxRationalBits,
    );
  if (delta.p === 0n || delta.p === delta.q)
    throw new RangeError('Failure probability must lie strictly between zero and one');
  const cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d;
  const min = (x: SignedRational, y: SignedRational) => (cmp(x, y) <= 0n ? x : y);
  const max = (x: SignedRational, y: SignedRational) => (cmp(x, y) >= 0n ? x : y);
  type Interval = { lo: SignedRational; hi: SignedRational };
  const add = (x: Interval, y: Interval): Interval => ({
    lo: a.add(x.lo, y.lo),
    hi: a.add(x.hi, y.hi),
  });
  const scale = (x: Interval, c: SignedRational): Interval =>
    c.n >= 0n
      ? { lo: a.mul(x.lo, c), hi: a.mul(x.hi, c) }
      : { lo: a.mul(x.hi, c), hi: a.mul(x.lo, c) };
  let failure = zero,
    totalShots = 0n;
  const shots = (s: Shots) => {
    if (
      !Number.isSafeInteger(s.plus) ||
      !Number.isSafeInteger(s.minus) ||
      s.plus < 0 ||
      s.minus < 0 ||
      s.plus + s.minus < 1 ||
      !Number.isSafeInteger(s.plus + s.minus)
    )
      throw new RangeError('Invalid binary Hadamard cohort counts');
    const count = BigInt(s.plus + s.minus),
      half = parse(s.halfWidth);
    if (half.n <= 0n || cmp(half, a.f(2n)) > 0n)
      throw new RangeError('Invalid Hadamard confidence width');
    const mean = a.f(BigInt(s.plus) - BigInt(s.minus), count);
    // Var(mean)≤1/N, rational Chebyshev, union bound across all X and Y.
    const tail = min(one, a.f(half.d * half.d, count * half.n * half.n));
    failure = a.add(failure, tail);
    totalShots += count;
    return {
      mean,
      interval: { lo: max(minusOne, a.sub(mean, half)), hi: min(one, a.add(mean, half)) },
    };
  };
  const left = r.leftCoefficients.map(a.pc),
    right = r.rightCoefficients.map(a.pc);
  const seen = new Set<string>(),
    ids = new Set<string>();
  let real: Interval = { lo: zero, hi: zero },
    imaginary: Interval = { lo: zero, hi: zero },
    point = a.zero;
  for (const c of r.cohorts) {
    if (
      !Number.isSafeInteger(c.row) ||
      c.row < 0 ||
      c.row >= m ||
      !Number.isSafeInteger(c.column) ||
      c.column < 0 ||
      c.column >= n ||
      !c.cohortId ||
      ids.has(c.cohortId)
    )
      throw new RangeError('Invalid cross-Krylov cohort identity');
    const key = c.row + ':' + c.column;
    if (seen.has(key)) throw new RangeError('Duplicate cross-Krylov coordinate');
    seen.add(key);
    ids.add(c.cohortId);
    const x = shots(c.x),
      y = shots(c.y),
      w = a.cscale(a.cmul(a.conj(left[c.row]!), right[c.column]!), alpha.n, alpha.d);
    real = add(real, add(scale(x.interval, w.re), scale(y.interval, a.neg(w.im))));
    imaginary = add(imaginary, add(scale(x.interval, w.im), scale(y.interval, w.re)));
    point = a.cadd(point, a.cmul(w, { re: x.mean, im: y.mean }));
  }
  const achieved = min(one, failure),
    common = {
      totalShots: totalShots.toString(),
      unionFailureUpper: serializeSignedRational(achieved),
      scope:
        'fixed-unnormalized-cross-krylov-contrast-iid-cohorts-not-ritz-spectrum-or-hardware' as const,
    };
  if (cmp(achieved, a.f(delta.p, delta.q)) > 0n)
    return { ...common, status: 'confidence-budget-not-certified' as const, contrast: null };
  const show = (v: Interval) => ({
    lower: serializeSignedRational(v.lo),
    upper: serializeSignedRational(v.hi),
  });
  return {
    ...common,
    status: 'simultaneous-fixed-contrast-certified' as const,
    contrast: { point: a.serialize(point), real: show(real), imaginary: show(imaginary) },
  };
}
