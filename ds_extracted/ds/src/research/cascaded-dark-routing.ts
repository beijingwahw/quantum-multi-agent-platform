import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
  type GaussianRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';
interface RationalInput {
  readonly numerator: number | string;
  readonly denominator: number | string;
}
export interface CascadedDarkRoutingRequest {
  readonly initialCouplingMasses: readonly RationalInput[];
  /** Rational exp(tau), tau = integrated nonnegative total coupling. */
  readonly oddsMultiplier: RationalInput;
  readonly maxIntegerBits: number;
}
function arithmetic(bits: number) {
  const A = boundedComplexRational(bits),
    zero = A.f(0n),
    one = A.f(1n);
  const parse = (r: RationalInput) =>
    A.pc({ realNumerator: r.numerator, imaginaryNumerator: 0, denominator: r.denominator }).re;
  const divide = (a: SignedRational, b: SignedRational) => {
    if (b.n <= 0n) throw new RangeError('Nonpositive cascaded routing divisor');
    return A.f(a.n * b.d, a.d * b.n);
  };
  const sum = (xs: readonly SignedRational[]) => xs.reduce((a, b) => A.add(a, b), zero);
  const eq = (a: SignedRational, b: SignedRational) => a.n === b.n && a.d === b.d;
  const odds = (x: SignedRational) => divide(x, A.sub(one, x));
  function masses(p: readonly SignedRational[]) {
    if (p.length < 2 || p.length > 32 || p.some((x) => x.n <= 0n) || !eq(sum(p), one))
      throw new RangeError('Cascaded routing needs strictly positive normalized masses');
  }
  function cumulative(p: readonly SignedRational[]) {
    let s = zero;
    return p.map((x) => {
      s = A.add(s, x);
      return s;
    });
  }
  function flow(p: readonly SignedRational[], z: SignedRational) {
    masses(p);
    if (z.n <= 0n) throw new RangeError('Positive odds multiplier required');
    const F = cumulative(p);
    const moved = F.map((x) => divide(A.mul(z, x), A.add(A.sub(one, x), A.mul(z, x))));
    const next = moved.map((x, i) => A.sub(x, moved[i - 1] ?? zero));
    masses(next);
    const invariants = (f: readonly SignedRational[]) =>
      f.slice(0, -2).map((x, i) => divide(odds(x), odds(f[i + 1]!)));
    const ratios = invariants(F),
      after = invariants(moved);
    if (ratios.some((x, i) => !eq(x, after[i]!))) throw new Error('Cascaded invariant failed');
    const derivatives = moved.map((x, i) =>
      A.sub(
        A.mul(x, A.sub(one, x)),
        i === 0 ? zero : A.mul(moved[i - 1]!, A.sub(one, moved[i - 1]!)),
      ),
    );
    if (
      derivatives.some(
        (x, i) => !eq(x, A.mul(next[i]!, A.sub(A.sub(one, moved[i]!), moved[i - 1] ?? zero))),
      )
    )
      throw new Error('Cascaded differential identity failed');
    return { next, cumulative: moved, ratios, derivatives };
  }
  function transfer(u: SignedRational, v: SignedRational) {
    const difference = A.sub(v, u);
    return divide(A.mul(difference, difference), A.mul(v, A.sub(one, u)));
  }
  function logBig(v: bigint) {
    const shift = Math.max(0, v.toString(2).length - 53);
    return Math.log(Number(v >> BigInt(shift))) + shift * Math.LN2;
  }
  const logMultiplier = (z: SignedRational) => logBig(z.n) - logBig(z.d);
  return {
    A,
    zero,
    one,
    parse,
    divide,
    sum,
    eq,
    odds,
    masses,
    cumulative,
    flow,
    transfer,
    logMultiplier,
  };
}
/** arXiv:2612.46386v1 Eqs.5–8/S7–S11: the complete-protection
 * normalized coupling flow is a common logistic odds translation.
 * Use rational exp(tau), not approximate ODE steps, for exact invariants.
 */
export function certifyCascadedDarkRouting(r: CascadedDarkRoutingRequest) {
  const a = arithmetic(r.maxIntegerBits),
    p = r.initialCouplingMasses.map(a.parse),
    z = a.parse(r.oddsMultiplier);
  if (z.n < z.d) throw new RangeError('Forward nonnegative coupling requires odds multiplier >= 1');
  const f = a.flow(p, z),
    ser = serializeSignedRational;
  // Exact four-node upstream/downstream block transfer under full protection
  // (supplement S5). The sole squared singular value uses the shared
  // logistic relation to eliminate square roots in S44.
  const fourNodeTransfer =
    p.length === 4
      ? (() => {
          const first = a.A.add(p[0]!, p[1]!),
            last = f.cumulative[1]!;
          const probability = a.transfer(first, last);
          return {
            rank: probability.n === 0n ? 0 : 1,
            squaredSingularValues: [ser(probability), ser(a.zero)],
            cannotTransmitTwoDimensionalEncoding: true as const,
          };
        })()
      : null;
  return {
    initialCouplingMasses: p.map(ser),
    finalCouplingMasses: f.next.map(ser),
    finalCumulative: f.cumulative.map(ser),
    invariantOddsRatios: f.ratios.map(ser),
    reducedTimeDerivatives: f.derivatives.map(ser),
    oddsMultiplier: ser(z),
    reducedTimeEstimate: a.logMultiplier(z),
    fourNodeTransfer,
    scope: 'complete-protection-real-coupling-model' as const,
  };
}
export interface CascadedInverseRoutingRequest {
  readonly initialFirstCoupling: RationalInput;
  readonly finalResidualFirstNode: RationalInput;
  readonly downstreamDistribution: readonly RationalInput[];
  readonly maxIntegerBits: number;
  /** Optional declared cap on exp(integrated total coupling). */
  readonly maxOddsMultiplier?: RationalInput;
}
/** Inverse route with finite endpoint populations, S28–S32. All desired
 * downstream masses are positive; exact zero channels or absent couplings
 * are outside the interior complete-protection model.
 */
export function designCascadedDarkRouting(r: CascadedInverseRoutingRequest) {
  const a = arithmetic(r.maxIntegerBits),
    epsI = a.parse(r.initialFirstCoupling),
    epsF = a.parse(r.finalResidualFirstNode);
  const finalFirst = a.A.sub(a.one, epsF),
    q = r.downstreamDistribution.map(a.parse);
  if (
    epsI.n <= 0n ||
    epsI.n >= epsI.d ||
    epsF.n <= 0n ||
    epsF.n >= epsF.d ||
    a.A.sub(finalFirst, epsI).n <= 0n ||
    q.length < 1 ||
    q.length > 31 ||
    q.some((x) => x.n <= 0n) ||
    !a.eq(a.sum(q), a.one)
  )
    throw new RangeError('Invalid interior cascaded route target');
  const final = [finalFirst, ...q.map((x) => a.A.mul(epsF, x))];
  const z = a.divide(a.odds(finalFirst), a.odds(epsI));
  const initial = a.flow(final, a.divide(a.one, z)).next;
  const replay = a.flow(initial, z);
  if (!a.eq(initial[0]!, epsI) || replay.next.some((v, i) => !a.eq(v, final[i]!)))
    throw new Error('Cascaded inverse routing replay invariant');
  const ser = serializeSignedRational;
  const cap = r.maxOddsMultiplier === undefined ? null : a.parse(r.maxOddsMultiplier);
  if (cap !== null && cap.n < cap.d) throw new RangeError('Invalid integrated coupling cap');
  return {
    initialCouplingMasses: initial.map(ser),
    finalCouplingMasses: final.map(ser),
    invariantOddsRatios: replay.ratios.map(ser),
    oddsMultiplier: ser(z),
    reducedTimeEstimate: a.logMultiplier(z),
    withinDeclaredOddsCap: cap === null ? null : z.n * cap.d <= cap.n * z.d,
    protectedTargetFidelity: ser(finalFirst),
    protectedFinalPopulations: [ser(epsF), ...q.map((v) => ser(a.A.mul(finalFirst, v)))],
    physicalNodeTargetFidelity: ser(a.transfer(epsI, finalFirst)),
    physicalNodeRadiativeLoss: ser(a.A.mul(epsI, a.A.sub(a.one, a.divide(a.one, z)))),
    scope: 'ideal-single-excitation-complete-protection-model' as const,
  };
}

export interface CascadedReducedProtectionRequest {
  readonly bright: readonly GaussianRationalInput[];
  /** Column vectors of a declared orthonormal dark-space frame and tau derivative. */
  readonly frame: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly derivative: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly maxIntegerBits: number;
}
/** Pointwise exact test of the reduced protection condition S33/S34
 * in the paper. It verifies a supplied differentiable frame jet at one
 * reduced-time point, not global existence or a solved control trajectory.
 */
export function certifyCascadedReducedProtection(r: CascadedReducedProtectionRequest) {
  const n = r.bright.length,
    k = r.frame.length;
  if (
    n < 2 ||
    n > 16 ||
    k < 1 ||
    k >= n ||
    r.derivative.length !== k ||
    [...r.frame, ...r.derivative].some((v) => v.length !== n)
  )
    throw new RangeError('Invalid reduced dark frame dimensions');
  const A = boundedComplexRational(r.maxIntegerBits),
    ser = serializeSignedRational,
    b = r.bright.map(A.pc),
    W = r.frame.map((v) => v.map(A.pc)),
    dW = r.derivative.map((v) => v.map(A.pc));
  const eq = (x: SignedRational, y: SignedRational) => x.n === y.n && x.d === y.d;
  const sub = (x: GaussianRational, y: GaussianRational) => A.cadd(x, A.cscale(y, -1n));
  const minusI = (x: GaussianRational): GaussianRational => ({ re: x.im, im: A.neg(x.re) });
  const one = A.f(1n),
    zero = A.f(0n);
  if (!eq(A.normV(b), one))
    throw new RangeError('Bright coupling vector must be exactly normalized');
  for (let i = 0; i < k; i++)
    for (let j = 0; j < k; j++) {
      const v = A.dot(W[i]!, W[j]!);
      if (!eq(v.re, i === j ? one : zero) || v.im.n !== 0n)
        throw new RangeError('Protected frame must be exactly orthonormal');
    }
  const darkness = W.reduce((s, w) => A.add(s, A.norm(A.dot(b, w))), zero);
  let tangentNorm = zero;
  for (let i = 0; i < k; i++)
    for (let j = 0; j < k; j++) {
      const v = A.cadd(A.dot(W[i]!, dW[j]!), A.dot(dW[i]!, W[j]!));
      tangentNorm = A.add(tangentNorm, A.norm(v));
    }
  const h = W.map((w, column) =>
    w.map((_, j) => {
      let result = A.zero;
      for (let l = 0; l < n; l++)
        if (l !== j) {
          const factor = A.cscale(minusI(A.cmul(b[j]!, A.conj(b[l]!))), j > l ? 1n : -1n, 2n);
          result = A.cadd(result, A.cmul(factor, w[l]!));
        }
      return A.cadd(result, minusI(dW[column]![j]!));
    }),
  );
  const internal = W.map((w) => h.map((v) => A.dot(w, v)));
  let leakage = zero;
  for (let i = 0; i < k; i++) {
    const residue = h[i]!.map((value, j) =>
      sub(
        value,
        W.reduce((s, w, l) => A.cadd(s, A.cmul(w[j]!, internal[l]![i]!)), A.zero),
      ),
    );
    leakage = A.add(leakage, A.normV(residue));
  }
  let hermitian = zero;
  for (let i = 0; i < k; i++)
    for (let j = 0; j < k; j++)
      hermitian = A.add(hermitian, A.norm(sub(internal[i]![j]!, A.conj(internal[j]![i]!))));
  const protectedPoint =
    darkness.n === 0n && tangentNorm.n === 0n && leakage.n === 0n && hermitian.n === 0n;
  return {
    status: protectedPoint ? ('protected-point' as const) : ('not-protected-point' as const),
    rank: k,
    fullDarkRank: n - 1,
    darknessResidualSquared: ser(darkness),
    orthonormalDerivativeResidualSquared: ser(tangentNorm),
    leakageResidualSquared: ser(leakage),
    internalHermiticityResidualSquared: ser(hermitian),
    internalHamiltonian: internal.map((row) => row.map(A.serialize)),
    scope: 'exact-declared-pointwise-reduced-protection-condition' as const,
  };
}
