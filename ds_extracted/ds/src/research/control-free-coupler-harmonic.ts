import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational as ser,
  type SignedRational as R,
} from './bounded-complex-rational.js';
export interface CouplerRational {
  readonly numerator: number | string;
  readonly denominator: number | string;
}
export interface CouplerLoop {
  /** Signed differential Josephson inductance plus series trace inductance, at the declared bias. */
  readonly branchInductance: readonly [CouplerRational, CouplerRational];
  readonly branchMutual: readonly [CouplerRational, CouplerRational];
  readonly capacitance: CouplerRational;
}
export interface ControlFreeCouplerRequest {
  readonly contextId: string;
  readonly nodeA: CouplerLoop;
  readonly nodeB: CouplerLoop;
  readonly couplerInductance: CouplerRational;
  readonly maxIntegerBits: number;
}
/** Exact harmonic Schur-complement implementation of arXiv:2612.41267v1
 * Eq.1–8. Signed branch differential inductances are allowed, but effective
 * total inductances and eliminated quadratic form must be positive definite.
 * Zero XY exchange in this declared harmonic model does not establish
 * nonlinear ZZ suppression or physical two-qubit gate fidelity. */
export function certifyControlFreeCouplerHarmonic(r: ControlFreeCouplerRequest) {
  if (
    typeof r.contextId !== 'string' ||
    r.contextId.trim().length === 0 ||
    r.contextId.length > 256
  )
    throw new RangeError('Invalid harmonic coupler identity');
  const A = boundedComplexRational(r.maxIntegerBits),
    { f, pc, add, sub, mul, scale } = A;
  const parse = (x: CouplerRational) =>
    pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  const div = (a: R, b: R) => {
    if (b.n === 0n) throw new RangeError('Singular harmonic coupler denominator');
    return b.n > 0n ? f(a.n * b.d, a.d * b.n) : f(-a.n * b.d, -a.d * b.n);
  };
  const positive = (x: R) => {
    if (x.n <= 0n) throw new RangeError('Harmonic coupler quadratic form is not positive definite');
    return x;
  };
  const sq = (x: R) => mul(x, x),
    fourth = (x: R) => sq(sq(x));
  const loop = (v: CouplerLoop) => {
    const l1 = parse(v.branchInductance[0]),
      l2 = parse(v.branchInductance[1]),
      m1 = parse(v.branchMutual[0]),
      m2 = parse(v.branchMutual[1]),
      C = positive(parse(v.capacitance)),
      den = add(l1, l2),
      L = positive(div(mul(l1, l2), den)),
      M = div(add(mul(m1, l2), mul(m2, l1)), den);
    return { l1, l2, m1, m2, C, L, M };
  };
  const a = loop(r.nodeA),
    b = loop(r.nodeB),
    lc = positive(parse(r.couplerInductance));
  const la = positive(sub(a.L, div(sq(a.M), lc))),
    lb = positive(sub(b.L, div(sq(b.M), lc))),
    off = div(mul(a.M, b.M), lc),
    delta = positive(sub(mul(la, lb), sq(off)));
  const omegaA2 = div(lb, mul(a.C, delta)),
    omegaB2 = div(la, mul(b.C, delta));
  const g4 = div(
    fourth(off),
    scale(mul(mul(fourth(delta), sq(a.C)), mul(sq(b.C), mul(omegaA2, omegaB2))), 16n),
  );
  const node = (x: ReturnType<typeof loop>) => ({
    branchInductance: [ser(x.l1), ser(x.l2)],
    branchMutual: [ser(x.m1), ser(x.m2)],
    capacitance: ser(x.C),
    effectiveInductance: ser(x.L),
    weightedMutual: ser(x.M),
  });
  const source = {
    contextId: r.contextId,
    nodeA: node(a),
    nodeB: node(b),
    couplerInductance: ser(lc),
  };
  return {
    modelDigest: createHash('sha256').update(JSON.stringify(source)).digest('hex'),
    nodeA: node(a),
    nodeB: node(b),
    effectiveInductanceMatrix: [
      [ser(la), ser(off)],
      [ser(off), ser(lb)],
    ],
    determinant: ser(delta),
    positiveDefinite: true,
    angularFrequencySquared: { a: ser(omegaA2), b: ser(omegaB2) },
    exchangeCouplingSign: off.n === 0n ? 0 : off.n > 0n ? -1 : 1,
    exchangeCouplingMagnitudeFourthPower: ser(g4),
    harmonicExchangeExactlyZero: off.n === 0n,
    zeroWeightedMutualNodes: [...(a.M.n === 0n ? ['A'] : []), ...(b.M.n === 0n ? ['B'] : [])],
    nonlinearZZCertified: false,
    hardwareAdvantageClaimAllowed: false as const,
  };
}

export interface CouplerIdleAdmissionRequest {
  readonly model: ControlFreeCouplerRequest;
  readonly maxAbsExchange: CouplerRational;
  readonly maxAbsResidualZZ: CouplerRational;
  readonly nonlinearZZEvidence?: {
    readonly harmonicModelDigest: string;
    readonly evidenceId: string;
    readonly origin: 'measured' | 'simulated' | 'synthetic';
    readonly lower: CouplerRational;
    readonly upper: CouplerRational;
  };
}
/** An exact harmonic zero must not be mistaken for a nonlinear idle permit.
 * Separately declared residual ZZ evidence is matched to the very same bias
 * model and its interval is checked without square roots or rounded rates. */
export function admitControlFreeCouplerIdle(r: CouplerIdleAdmissionRequest) {
  const model = certifyControlFreeCouplerHarmonic(r.model),
    A = boundedComplexRational(r.model.maxIntegerBits),
    { pc, mul, f } = A;
  const parse = (x: CouplerRational) =>
    pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  const cmp = (a: R, b: R) => a.n * b.d - b.n * a.d,
    abs = (x: R) => f(x.n < 0n ? -x.n : x.n, x.d),
    maxExchange = parse(r.maxAbsExchange),
    maxZZ = parse(r.maxAbsResidualZZ);
  if (maxExchange.n < 0n || maxZZ.n < 0n) throw new RangeError('Negative coupler idle threshold');
  const sq = (x: R) => mul(x, x),
    bound = sq(sq(maxExchange)),
    g4 = parse(model.exchangeCouplingMagnitudeFourthPower),
    exchangePass = cmp(g4, bound) <= 0n;
  let zzPass: boolean | null = null,
    zzAbs: ReturnType<typeof ser> | null = null;
  if (r.nonlinearZZEvidence !== undefined) {
    const e = r.nonlinearZZEvidence,
      origin: unknown = e.origin;
    if (
      e.harmonicModelDigest !== model.modelDigest ||
      typeof e.evidenceId !== 'string' ||
      e.evidenceId.trim().length === 0 ||
      e.evidenceId.length > 256 ||
      !['measured', 'simulated', 'synthetic'].includes(origin as string)
    )
      throw new RangeError('Mismatched nonlinear coupler evidence');
    const lo = parse(e.lower),
      hi = parse(e.upper);
    if (cmp(lo, hi) > 0n) throw new RangeError('Reversed nonlinear ZZ interval');
    const worst = cmp(abs(lo), abs(hi)) >= 0n ? abs(lo) : abs(hi);
    zzAbs = ser(worst);
    zzPass = cmp(worst, maxZZ) <= 0n;
  }
  return {
    modelDigest: model.modelDigest,
    harmonicExchangeMeetsThreshold: exchangePass,
    nonlinearZZMeetsThreshold: zzPass,
    nonlinearZZMaxAbsolute: zzAbs,
    evidenceId: r.nonlinearZZEvidence?.evidenceId ?? null,
    evidenceOrigin: r.nonlinearZZEvidence?.origin ?? null,
    status: !exchangePass
      ? 'exchange-not-admitted'
      : zzPass === null
        ? 'nonlinear-evidence-required'
        : zzPass
          ? 'both-declared-thresholds-met'
          : 'residual-zz-not-admitted',
    declaredIdleBudgetAdmitted: exchangePass && zzPass === true,
    physicalHardwareIdleCertified: false as const,
  };
}
