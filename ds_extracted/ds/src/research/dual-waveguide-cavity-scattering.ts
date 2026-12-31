import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational as ser,
  type GaussianRational as C,
  type SignedRational as R,
} from './bounded-complex-rational.js';
import type { EffectiveHamiltonianRational as Rational } from './quasidegenerate-effective-hamiltonian.js';
export interface DualWaveguideCavityScatteringRequest {
  readonly cavityWaveguideDecay: Rational;
  readonly freeSpaceDecay: Rational;
  readonly probeCavityWaveguideDecay: Rational;
  readonly probeAuxiliaryWaveguideDecay: Rational;
  readonly mirrorDimerCoupling: Rational;
  readonly probeDetuning: Rational;
  readonly incidentDetuning: Rational;
  /** Inside the cavity, φ=k0 d_a=phaseQuarterPi * π/4, integer 1..7. */
  readonly phaseQuarterPi: number;
  readonly maxIntegerBits?: number;
}
type Polynomial = C[];
/** Exact rational intracavity response from arXiv:2612.41097v1 Eqs. 26–29.
 * For the declared quarter-pi grid sin² and cos² are rational. Compute
 * the resolvent through block polynomials rather than singular eigenvector
 * projectors; decoupled modes and removable zeros are treated explicitly. */
export function certifyDualWaveguideCavityScattering(o: DualWaveguideCavityScatteringRequest) {
  const A = boundedComplexRational(o.maxIntegerBits ?? 4096),
    { f, add, sub, mul, cadd, cmul, conj, norm } = A,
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
    D = parse(o.incidentDetuning);
  const phase = o.phaseQuarterPi;
  if (
    GA.n <= 0n ||
    GF.n < 0n ||
    GP.n < 0n ||
    GB.n <= 0n ||
    !Number.isSafeInteger(phase) ||
    phase < 1 ||
    phase > 7
  )
    throw new RangeError('Invalid passive intracavity scattering context');
  const cr = (re: R, im: R = z): C => ({ re, im }),
    cneg = (x: C) => cr(A.neg(x.re), A.neg(x.im));
  const zero = cr(z),
    unit = cr(one),
    isZero = (x: C) => x.re.n === 0n && x.im.n === 0n;
  const rdiv = (x: R, y: R) => {
    if (y.n <= 0n) throw new RangeError('Nonpositive cavity norm denominator');
    return f(x.n * y.d, x.d * y.n);
  };
  const cdiv = (a: C, b: C) => {
    const den = norm(b),
      m = cmul(a, conj(b));
    return cr(rdiv(m.re, den), rdiv(m.im, den));
  };
  const pAdd = (p: Polynomial, q: Polynomial) =>
    Array.from({ length: Math.max(p.length, q.length) }, (_, i) =>
      cadd(p[i] ?? zero, q[i] ?? zero),
    );
  const pNeg = (p: Polynomial) => p.map(cneg);
  const pMul = (p: Polynomial, q: Polynomial) => {
    const t = Array<C>(p.length + q.length - 1).fill(zero);
    for (let i = 0; i < p.length; i++)
      for (let j = 0; j < q.length; j++) t[i + j] = cadd(t[i + j]!, cmul(p[i]!, q[j]!));
    return t;
  };
  const sin2 = phase % 4 === 0 ? z : phase % 2 === 0 ? one : f(1n, 2n),
    cos2 = sub(one, sin2);
  const aDisc = sub(mul(GA, GA), mul(J, J)),
    Jplus = add(J, A.scale(GA, 2n));
  const sDisc = sub(mul(Jplus, Jplus), mul(GA, GA));
  const center = cr(D, add(GA, GF)),
    centerSquared = cmul(center, center);
  // Taylor polynomials in a local real detuning shift ε around the requested
  // D. The first nonzero coefficient handles cancellation at a real pole.
  const DA = [cadd(centerSquared, cr(aDisc)), A.cscale(center, 2n), unit],
    DS = [cadd(centerSquared, cr(A.neg(sDisc))), A.cscale(center, 2n), unit];
  const feedbackScale = A.scale(mul(mul(add(J, GA), GA), GP), 4n);
  const NA = cr(z, mul(feedbackScale, sin2)),
    NS = cr(z, A.neg(mul(feedbackScale, cos2)));
  const activeA = !isZero(NA),
    activeS = !isZero(NS);
  const own = [cr(sub(D, dp), add(add(GP, GB), GF)), unit];
  const denomA = activeA ? DA : [unit],
    denomS = activeS ? DS : [unit];
  const numerator = pMul(denomA, denomS);
  let denominator = pMul(own, numerator);
  if (activeA) denominator = pAdd(denominator, pNeg(pMul([NA], denomS)));
  if (activeS) denominator = pAdd(denominator, pNeg(pMul([NS], denomA)));
  const numOrder = numerator.findIndex((x) => !isZero(x)),
    denOrder = denominator.findIndex((x) => !isZero(x));
  if (numOrder < 0 || denOrder < 0 || denOrder > numOrder)
    throw new RangeError('Nonremovable real probe response pole');
  const G = numOrder > denOrder ? zero : cdiv(numerator[numOrder]!, denominator[denOrder]!);
  const reflection = cmul(cr(z, A.neg(GB)), G),
    transmission = cadd(unit, reflection);
  const R = norm(reflection),
    T = norm(transmission),
    missing = sub(one, add(R, T));
  if (missing.n < 0n) throw new Error('Dual-waveguide response violates passivity');
  const modelDigest = createHash('sha256')
    .update(
      JSON.stringify({
        GA: ser(GA),
        GF: ser(GF),
        GP: ser(GP),
        GB: ser(GB),
        J: ser(J),
        dp: ser(dp),
        phase,
      }),
    )
    .digest('hex');
  return {
    modelDigest,
    incidentDetuning: ser(D),
    phaseQuarterPi: phase,
    sineSquared: ser(sin2),
    cosineSquared: ser(cos2),
    antisymmetricDiscriminant: ser(aDisc),
    symmetricDiscriminant: ser(sDisc),
    antisymmetricRegime:
      aDisc.n > 0n ? 'decay-split' : aDisc.n < 0n ? 'frequency-split' : 'exceptional-point',
    symmetricRegime:
      sDisc.n > 0n ? 'frequency-split' : sDisc.n < 0n ? 'decay-split' : 'exceptional-point',
    antisymmetricFeedbackActive: activeA,
    symmetricFeedbackActive: activeS,
    probeResponseNumeratorOrder: numOrder,
    probeResponseDenominatorOrder: denOrder,
    removableProbePoleCanceled: denOrder > 0,
    exactTransparencyZero: numOrder > denOrder,
    probeGreen: A.serialize(G),
    reflectionAmplitude: A.serialize(reflection),
    transmissionAmplitude: A.serialize(transmission),
    reflectionProbability: ser(R),
    transmissionProbability: ser(T),
    probabilityOutsideAuxiliaryPorts: ser(missing),
    passivityVerified: true as const,
    nonHermitianPoleSplittingDoesNotCertifyMeasuredDoublet: true as const,
    idealWeakExcitationMarkovModelOnly: true as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
