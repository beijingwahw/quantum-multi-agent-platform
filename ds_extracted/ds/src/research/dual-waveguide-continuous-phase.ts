import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational as ser,
  type SignedRational as R,
  type GaussianRational as C,
} from './bounded-complex-rational.js';
import { rationalPiTrigIntervals, TRIG_INTERVAL_SCALE } from '../utils/rational-trig-interval.js';
import {
  certifyDualWaveguideCavityScattering,
  type DualWaveguideCavityScatteringRequest,
} from './dual-waveguide-cavity-scattering.js';
import type { EffectiveHamiltonianRational as Rational } from './quasidegenerate-effective-hamiltonian.js';

export interface ContinuousCavityPhaseRequest extends Omit<
  DualWaveguideCavityScatteringRequest,
  'phaseQuarterPi'
> {
  /** φ/π, strictly inside the cavity interval (0,2). */
  readonly phaseOverPi: Rational;
}
type Interval = { lo: R; hi: R };
/** Eq. 26–29 of arXiv:2612.41097v1 evaluated with rigorous angular
 * uncertainty. The inverse response is affine in the one shared sin²φ
 * coordinate; cos²φ is its complement, not an independent parameter.
 * Exact quadratic extrema and pointwise passivity avoid a false resonance
 * from independent interval division. */
export function certifyContinuousDualWaveguidePhase(o: ContinuousCavityPhaseRequest) {
  const A = boundedComplexRational(o.maxIntegerBits ?? 4096),
    { f, add, sub, mul, scale, cadd, cmul, conj, norm } = A,
    z = f(0n),
    one = f(1n);
  const parse = (x: Rational) =>
    A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  const GA = parse(o.cavityWaveguideDecay),
    GF = parse(o.freeSpaceDecay),
    GP = parse(o.probeCavityWaveguideDecay),
    GB = parse(o.probeAuxiliaryWaveguideDecay),
    J = parse(o.mirrorDimerCoupling),
    dp = parse(o.probeDetuning),
    D = parse(o.incidentDetuning),
    phase = parse(o.phaseOverPi);
  if (
    GA.n <= 0n ||
    GF.n < 0n ||
    GP.n < 0n ||
    GB.n <= 0n ||
    phase.n <= 0n ||
    phase.n >= 2n * phase.d
  )
    throw new RangeError('Invalid continuous passive intracavity context');
  const cmp = (a: R, b: R) => a.n * b.d - b.n * a.d,
    min = (a: R, b: R) => (cmp(a, b) <= 0n ? a : b),
    max = (a: R, b: R) => (cmp(a, b) >= 0n ? a : b);
  const div = (a: R, b: R) => {
    if (b.n <= 0n) throw new RangeError('Nonpositive continuous cavity divisor');
    return f(a.n * b.d, a.d * b.n);
  };
  const cr = (re: R, im: R = z): C => ({ re, im }),
    neg = (a: C) => cr(A.neg(a.re), A.neg(a.im)),
    cz = (a: C) => a.re.n === 0n && a.im.n === 0n;
  const cdiv = (a: C, b: C) => {
    const den = norm(b),
      c = cmul(a, conj(b));
    return cr(div(c.re, den), div(c.im, den));
  };
  const serialize = (r: Interval) => ({ lower: ser(r.lo), upper: ser(r.hi) });
  const unitInterval = (v: R): Interval => ({ lo: v, hi: v });
  const union = (a: Interval, b: Interval): Interval => ({
    lo: min(a.lo, b.lo),
    hi: max(a.hi, b.hi),
  });
  let sine: Interval;
  if ((4n * phase.n) % phase.d === 0n) {
    const q = Number((4n * phase.n) / phase.d);
    sine = unitInterval(q % 4 === 0 ? z : q % 2 === 0 ? one : f(1n, 2n));
  } else {
    const x = rationalPiTrigIntervals(phase.n, phase.d).sin,
      S = TRIG_INTERVAL_SCALE;
    const abs = (v: bigint) => (v < 0n ? -v : v);
    const lo =
      x.lower <= 0n && x.upper >= 0n
        ? 0n
        : abs(x.lower) < abs(x.upper)
          ? abs(x.lower)
          : abs(x.upper);
    const hi = abs(x.lower) > abs(x.upper) ? abs(x.lower) : abs(x.upper);
    sine = { lo: f(lo * lo, S * S), hi: min(one, f(hi * hi, S * S)) };
  }
  const center = cr(D, add(GA, GF)),
    centerSquared = cmul(center, center),
    aDisc = sub(mul(GA, GA), mul(J, J)),
    jPlus = add(J, scale(GA, 2n)),
    sDisc = sub(mul(jPlus, jPlus), mul(GA, GA)),
    DA = cadd(centerSquared, cr(aDisc)),
    DS = cadd(centerSquared, cr(A.neg(sDisc)));
  const F = scale(mul(mul(add(J, GA), GA), GP), 4n),
    m = cr(sub(D, dp), add(add(GP, GB), GF));
  let Rb: Interval,
    Tb: Interval,
    Mb: Interval,
    status = 'regular-affine';
  const exactEndpoint = (quarter: number) => {
    const x = certifyDualWaveguideCavityScattering({ ...o, phaseQuarterPi: quarter });
    return {
      R: unitInterval(parse(x.reflectionProbability)),
      T: unitInterval(parse(x.transmissionProbability)),
      M: unitInterval(parse(x.probabilityOutsideAuxiliaryPorts)),
    };
  };
  if (F.n !== 0n && (cz(DA) || cz(DS))) {
    const aPole = cz(DA),
      activePossible = aPole ? sine.hi.n > 0n : cmp(sine.lo, one) < 0n,
      inactivePossible = aPole ? sine.lo.n === 0n : cmp(sine.hi, one) === 0n;
    if (!activePossible && !inactivePossible) throw new Error('Missing continuous pole branch');
    if (activePossible) {
      Rb = unitInterval(z);
      Tb = unitInterval(one);
      Mb = unitInterval(z);
      status = 'active-dark-pole';
    } else {
      const p = exactEndpoint(aPole ? 4 : 2);
      Rb = p.R;
      Tb = p.T;
      Mb = p.M;
      status = 'inactive-dark-pole';
    }
    if (activePossible && inactivePossible) {
      const p = exactEndpoint(aPole ? 4 : 2);
      Rb = union(Rb, p.R);
      Tb = union(Tb, p.T);
      Mb = union(Mb, p.M);
      status = 'union-of-active-and-inactive-pole';
    }
  } else {
    const as = F.n === 0n ? cr(z) : cdiv(cr(z, F), DA),
      ss = F.n === 0n ? cr(z) : cdiv(cr(z, A.neg(F)), DS),
      a = cadd(m, neg(ss)),
      b = cadd(ss, neg(as));
    const evalAt = (a: C, s: R) => cadd(a, cr(mul(b.re, s), mul(b.im, s)));
    const squareExtrema = (a: C): Interval => {
      const lo = norm(evalAt(a, sine.lo)),
        hi = norm(evalAt(a, sine.hi));
      let lower = min(lo, hi);
      const upper = max(lo, hi),
        quadratic = norm(b);
      if (quadratic.n > 0n) {
        const linear = cmul(a, conj(b)).re,
          vertex = div(A.neg(linear), quadratic);
        if (cmp(vertex, sine.lo) >= 0n && cmp(vertex, sine.hi) <= 0n)
          lower = min(lower, norm(evalAt(a, vertex)));
      }
      return { lo: lower, hi: upper };
    };
    const den = squareExtrema(a),
      trans = squareExtrema(cadd(a, cr(z, A.neg(GB))));
    if (den.lo.n <= 0n)
      throw new RangeError('Continuous cavity inverse response not separated from zero');
    // 1-R-T = 2 GB (Im z - GB) / |z|², linear numerator, verifies
    // pointwise passivity across the full angular enclosure.
    const missingNumerator = (s: R) => scale(mul(GB, sub(evalAt(a, s).im, GB)), 2n);
    const ml = missingNumerator(sine.lo),
      mh = missingNumerator(sine.hi),
      missing = { lo: min(ml, mh), hi: max(ml, mh) };
    if (missing.lo.n < 0n) throw new RangeError('Continuous phase passivity not certified');
    const ratio = (x: Interval): Interval => ({
      lo: max(z, div(x.lo, den.hi)),
      hi: min(one, div(x.hi, den.lo)),
    });
    Rb = ratio(unitInterval(mul(GB, GB)));
    Tb = ratio(trans);
    Mb = ratio(missing);
  }
  const modelDigest = createHash('sha256')
    .update(
      JSON.stringify({
        GA: ser(GA),
        GF: ser(GF),
        GP: ser(GP),
        GB: ser(GB),
        J: ser(J),
        dp: ser(dp),
        D: ser(D),
        phase: ser(phase),
      }),
    )
    .digest('hex');
  return {
    modelDigest,
    phaseOverPi: ser(phase),
    sineSquared: serialize(sine),
    cosineSquared: serialize({ lo: sub(one, sine.hi), hi: sub(one, sine.lo) }),
    responseRegime: status,
    reflectionProbability: serialize(Rb),
    transmissionProbability: serialize(Tb),
    probabilityOutsideAuxiliaryPorts: serialize(Mb),
    sharedAngularCoordinate: true as const,
    passivityVerified: true as const,
    idealWeakExcitationMarkovModelOnly: true as const,
    experimentalCalibrationVerified: false as const,
  };
}
