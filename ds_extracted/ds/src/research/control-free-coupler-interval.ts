import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational as ser,
  type SignedRational as R,
} from './bounded-complex-rational.js';
import type { CouplerRational } from './control-free-coupler-harmonic.js';
export interface CouplerInterval {
  readonly lower: CouplerRational;
  readonly upper: CouplerRational;
}
export interface CouplerLoopInterval {
  readonly branchInductance: readonly [CouplerInterval, CouplerInterval];
  readonly branchMutual: readonly [CouplerInterval, CouplerInterval];
  readonly capacitance: CouplerInterval;
}
export interface ControlFreeCouplerIntervalRequest {
  readonly contextId: string;
  readonly nodeA: CouplerLoopInterval;
  readonly nodeB: CouplerLoopInterval;
  readonly couplerInductance: CouplerInterval;
  readonly maxAbsExchange: CouplerRational;
  readonly maxIntegerBits: number;
}
/** Conservative robust harmonic idle certificate over positive inductance
 * intervals. Weighted branch mutual extrema are attained at corners because
 * each varying weight is linear-fractional on a positive denominator. Later
 * Schur-complement interval arithmetic may lose correlation, so failure to
 * prove positive definiteness or the exchange budget is inconclusive. */
export function certifyControlFreeCouplerInterval(r: ControlFreeCouplerIntervalRequest) {
  if (
    typeof r.contextId !== 'string' ||
    r.contextId.trim().length === 0 ||
    r.contextId.length > 256
  )
    throw new RangeError('Invalid robust coupler context');
  const A = boundedComplexRational(r.maxIntegerBits),
    { f, pc, add, sub, mul, scale } = A;
  const zero = f(0n),
    cmp = (a: R, b: R) => a.n * b.d - b.n * a.d,
    abs = (v: R) => f(v.n < 0n ? -v.n : v.n, v.d),
    sq = (x: R) => mul(x, x),
    fourth = (x: R) => sq(sq(x)),
    div = (x: R, y: R) => {
      if (y.n <= 0n) throw new RangeError('Nonpositive interval divisor');
      return f(x.n * y.d, x.d * y.n);
    };
  const parse = (x: CouplerRational) =>
    pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  type I = readonly [R, R];
  const interval = (x: CouplerInterval, positive = false): I => {
    const lo = parse(x.lower),
      hi = parse(x.upper);
    if (cmp(lo, hi) > 0n || (positive && lo.n <= 0n))
      throw new RangeError('Invalid coupler interval domain');
    return [lo, hi];
  };
  const bounds = (xs: R[]): I =>
    xs.reduce<I>(
      ([lo, hi], x) => [cmp(x, lo) < 0n ? x : lo, cmp(x, hi) > 0n ? x : hi],
      [xs[0]!, xs[0]!],
    );
  const product = (x: I, y: I) => bounds(x.flatMap((a) => y.map((b) => mul(a, b))));
  const square = (x: I): I => {
    const v = bounds(x.map(sq));
    return [x[0].n <= 0n && x[1].n >= 0n ? zero : v[0], v[1]];
  };
  const divide = (x: I, y: I) => product(x, [div(f(1n), y[1]), div(f(1n), y[0])]);
  const minus = (x: I, y: I): I => [sub(x[0], y[1]), sub(x[1], y[0])];
  const loop = (x: CouplerLoopInterval) => {
    const l1 = interval(x.branchInductance[0], true),
      l2 = interval(x.branchInductance[1], true),
      m1 = interval(x.branchMutual[0]),
      m2 = interval(x.branchMutual[1]),
      C = interval(x.capacitance, true);
    const parallel = (a: R, b: R) => div(mul(a, b), add(a, b));
    const L: I = [parallel(l1[0], l2[0]), parallel(l1[1], l2[1])],
      weighted: R[] = [];
    for (const a of l1)
      for (const b of l2)
        for (const c of m1)
          for (const d of m2) weighted.push(div(add(mul(c, b), mul(d, a)), add(a, b)));
    return { l1, l2, m1, m2, C, L, M: bounds(weighted) };
  };
  const a = loop(r.nodeA),
    b = loop(r.nodeB),
    lc = interval(r.couplerInductance, true),
    threshold = parse(r.maxAbsExchange);
  if (threshold.n < 0n) throw new RangeError('Negative coupler exchange threshold');
  const la = minus(a.L, divide(square(a.M), lc)),
    lb = minus(b.L, divide(square(b.M), lc)),
    off = divide(product(a.M, b.M), lc),
    delta = minus(product(la, lb), square(off));
  const positive = la[0].n > 0n && lb[0].n > 0n && delta[0].n > 0n,
    offAbs = cmp(abs(off[0]), abs(off[1])) >= 0n ? abs(off[0]) : abs(off[1]);
  // Eq.8 with the exact local frequencies substituted eliminates all square roots:
  // |g|^4 = M_eff^4 / (16 Δ^2 C_A C_B L_Aeff L_Beff).
  const upper = positive
    ? div(
        fourth(offAbs),
        scale(mul(mul(sq(delta[0]), mul(a.C[0], b.C[0])), mul(la[0], lb[0])), 16n),
      )
    : null;
  const si = (x: I) => ({ lower: ser(x[0]), upper: ser(x[1]) }),
    sl = (x: ReturnType<typeof loop>) => ({
      branchInductance: [si(x.l1), si(x.l2)],
      branchMutual: [si(x.m1), si(x.m2)],
      capacitance: si(x.C),
    });
  const pass = upper === null ? null : cmp(upper, fourth(threshold)) <= 0n;
  return {
    modelDigest: createHash('sha256')
      .update(
        JSON.stringify({
          contextId: r.contextId,
          nodeA: sl(a),
          nodeB: sl(b),
          couplerInductance: si(lc),
          maxAbsExchange: ser(threshold),
        }),
      )
      .digest('hex'),
    weightedMutual: { a: si(a.M), b: si(b.M) },
    effectiveInductance: { a: si(la), b: si(lb), mutual: si(off) },
    determinant: si(delta),
    positiveDefiniteThroughoutCertified: positive,
    exchangeMagnitudeFourthPowerUpper: upper === null ? null : ser(upper),
    exchangeBudgetCertified: pass,
    status: !positive
      ? 'positive-definiteness-not-certified'
      : pass
        ? 'harmonic-exchange-budget-certified'
        : 'harmonic-exchange-budget-not-certified',
    nonlinearZZCertified: false,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
