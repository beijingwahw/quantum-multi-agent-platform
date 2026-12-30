import { createHash } from 'node:crypto';
import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import type {
  planVolterraOdeGridResources,
  VolterraOdeGridResourcePlanRequest,
} from './volterra-ode-grid-resource-plan.js';
export type VolterraOdeGridResourcePlanReport = ReturnType<typeof planVolterraOdeGridResources>;
/** Verify the exact integer ceiling and minimal dyadic sample count
 * through bracketing inequalities rather than the producer's loop. */
export function verifyVolterraOdeGridResources(
  input: VolterraOdeGridResourcePlanRequest,
  claimed: VolterraOdeGridResourcePlanReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    A = boundedComplexRational(r.maxIntegerBits),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator }).re,
    integer = (s: string) => {
      if (typeof s !== 'string' || s.length > 1235 || !/^[1-9][0-9]*$/.test(s))
        throw new RangeError('Invalid bounded grid integer');
      return BigInt(s);
    },
    cap = integer(r.maxSampleCount);
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  try {
    const T = f(r.totalTime),
      alpha = f(r.matrixNormUpper),
      V = f(r.totalVariationUpper),
      M = f(r.propagatorNormUpper),
      Mu = f(r.solutionNormUpper),
      rt = f(r.terminalNormLower),
      eps = f(r.epsilon),
      cmp = (a: typeof T, b: typeof T) => a.n * b.d - b.n * a.d;
    if (
      T.n <= 0n ||
      alpha.n <= 0n ||
      V.n < 0n ||
      cmp(M, Mu) < 0n ||
      Mu.n < Mu.d ||
      rt.n <= 0n ||
      cmp(rt, Mu) > 0n ||
      eps.n <= 0n ||
      4n * eps.n > eps.d
    )
      throw new RangeError('Invalid Volterra theorem input');
    const tau = integer(c.segments),
      D = integer(c.samplesPerSegment),
      twice = A.scale(A.mul(alpha, T), 2n);
    if (
      tau < 7n ||
      tau * twice.d < twice.n ||
      (tau > 7n && (tau - 1n) * twice.d >= twice.n) ||
      (D & (D - 1n)) !== 0n
    )
      return mismatch('segment count or dyadic sample count not minimal');
    const h = A.scale(T, 1n, tau),
      ratio = A.f(Mu.n * rt.d, Mu.d * rt.n),
      v = A.mul(A.mul(alpha, alpha), T),
      num = A.scale(A.mul(A.mul(A.mul(h, M), ratio), A.add(V, v)), 32n),
      raw = A.f(num.n * eps.d, num.d * eps.n),
      minimum = raw.n < raw.d ? A.f(1n) : raw;
    if (D * minimum.d < minimum.n || (D > 1n && (D >> 1n) * minimum.d >= minimum.n))
      return mismatch('dyadic sample count fails exact minimal threshold');
    const count = tau * D,
      indexBits = D.toString(2).length - 1,
      totalBits = (count - 1n).toString(2).length,
      admitted = count <= cap,
      digest = createHash('sha256')
        .update(JSON.stringify([r, tau.toString(), D.toString()]))
        .digest('hex');
    if (count.toString(2).length > r.maxIntegerBits || cap.toString(2).length > r.maxIntegerBits)
      return {
        status: 'Volterra-grid-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    if (
      JSON.stringify([
        c.modelDigest,
        c.segmentDuration,
        c.minimumSamplesPerSegment,
        c.sampleCount,
        c.sampleIndexBits,
        c.withinSegmentIndexBits,
        c.admitted,
        c.theoremInputBoundsIndependentlyEstablished,
        c.actualOracleQueriesMeasured,
      ]) !==
      JSON.stringify([
        digest,
        serializeSignedRational(h),
        serializeSignedRational(minimum),
        count.toString(),
        totalBits,
        indexBits,
        admitted,
        false,
        false,
      ])
    )
      return mismatch('grid resource ledger identity differs');
    return {
      status: 'verified-Volterra-grid-resource-plan' as const,
      certificate: {
        modelDigest: digest,
        admitted,
        sampleCount: count.toString(),
        actualOracleQueriesMeasured: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Volterra-grid-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
