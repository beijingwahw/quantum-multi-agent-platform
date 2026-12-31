import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface VolterraOdeGridResourcePlanRequest {
  readonly totalTime: Fraction;
  readonly matrixNormUpper: Fraction;
  readonly totalVariationUpper: Fraction;
  readonly propagatorNormUpper: Fraction;
  readonly solutionNormUpper: Fraction;
  readonly terminalNormLower: Fraction;
  readonly epsilon: Fraction;
  readonly maxSampleCount: string;
  readonly maxIntegerBits: number;
}
/** Exact rational grid sizing for Eq. (54), arXiv:2612.45795:
 * tau=max(7,ceil(2 alpha T)); D next power of two above the declared
 * Euler/variation threshold. Resource cap failure is explicit. Bounds are
 * caller-declared and no query schedule or continuous error is measured. */
export function planVolterraOdeGridResources(input: VolterraOdeGridResourcePlanRequest) {
  const r = structuredClone(input),
    b = r.maxIntegerBits,
    A = boundedComplexRational(b),
    f = (x: Fraction) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator }).re,
    ceil = (x: SignedRational) => (x.n + x.d - 1n) / x.d,
    div = (x: SignedRational, y: SignedRational) => A.f(x.n * y.d, x.d * y.n),
    compare = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    scope = 'exact-declared-Volterra-ODE-grid-sizing-resource-admission' as const;
  if (
    typeof r.maxSampleCount !== 'string' ||
    r.maxSampleCount.length > 1235 ||
    !/^[1-9][0-9]*$/.test(r.maxSampleCount)
  )
    throw new RangeError('Invalid max sample count');
  try {
    const T = f(r.totalTime),
      alpha = f(r.matrixNormUpper),
      V = f(r.totalVariationUpper),
      M = f(r.propagatorNormUpper),
      Mu = f(r.solutionNormUpper),
      rt = f(r.terminalNormLower),
      eps = f(r.epsilon),
      one = A.f(1n);
    if (
      T.n <= 0n ||
      alpha.n <= 0n ||
      V.n < 0n ||
      compare(M, Mu) < 0n ||
      compare(Mu, one) < 0n ||
      rt.n <= 0n ||
      compare(rt, Mu) > 0n ||
      eps.n <= 0n ||
      4n * eps.n > eps.d
    )
      throw new RangeError('Invalid Volterra declared theorem norm parameters');
    const rawTau = ceil(A.scale(A.mul(alpha, T), 2n)),
      tau = rawTau < 7n ? 7n : rawTau,
      h = A.scale(T, 1n, tau),
      R = div(Mu, rt),
      term = A.add(V, A.mul(A.mul(alpha, alpha), T)),
      threshold = A.scale(div(A.mul(A.mul(A.mul(h, M), R), term), eps), 32n),
      minimum = compare(threshold, one) < 0n ? one : threshold;
    let D = 1n,
      indexBits = 0;
    while (D * minimum.d < minimum.n) {
      D <<= 1n;
      indexBits++;
      if (indexBits > b) throw new RangeError('Grid integer budget exceeded');
    }
    const sampleCount = tau * D,
      cap = BigInt(r.maxSampleCount),
      admitted = sampleCount <= cap,
      timeIndexBits = (sampleCount - 1n).toString(2).length;
    if (sampleCount.toString(2).length > b || cap.toString(2).length > b)
      throw new RangeError('Grid integer budget exceeded');
    return {
      status: admitted
        ? ('certified-Volterra-grid-resource-admitted' as const)
        : ('certified-Volterra-grid-resource-cap-exceeded' as const),
      scope,
      certificate: {
        modelDigest: createHash('sha256')
          .update(JSON.stringify([r, tau.toString(), D.toString()]))
          .digest('hex'),
        segments: tau.toString(),
        segmentDuration: serializeSignedRational(h),
        minimumSamplesPerSegment: serializeSignedRational(minimum),
        samplesPerSegment: D.toString(),
        sampleCount: sampleCount.toString(),
        sampleIndexBits: timeIndexBits,
        withinSegmentIndexBits: indexBits,
        admitted,
        theoremInputBoundsIndependentlyEstablished: false as const,
        actualOracleQueriesMeasured: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Volterra-grid-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
