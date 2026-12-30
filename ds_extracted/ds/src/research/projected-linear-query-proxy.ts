import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  certifyProjectedLinearResidualCorrection,
  type ProjectedLinearResidualCorrectionRequest,
} from './projected-linear-residual-correction.js';
import { verifyProjectedLinearResidualCorrection } from './projected-linear-residual-correction-replay.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface ProjectedLinearQueryProxyRequest {
  readonly system: ProjectedLinearResidualCorrectionRequest;
  readonly epsilon: Fraction;
  readonly blockEncodingNormalization: Fraction;
  readonly dyadicPrecisionBits: number;
}
/** Compute explicit rounded-up dimensionless norm terms motivated by
 * arXiv:2612.45795 Theorem 1 from an independently replayed finite system.
 * These are asymptotic term proxies, not fixed-constant query counts. */
export function certifyProjectedLinearQueryProxy(input: ProjectedLinearQueryProxyRequest) {
  const r = structuredClone(input),
    bits = r.system.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (!safe(r.dyadicPrecisionBits, 0, 64))
    throw new RangeError('Invalid dyadic query proxy precision');
  const scope = 'finite-projected-linear-norm-query-term-proxy-not-oracle-count' as const,
    system = certifyProjectedLinearResidualCorrection(r.system),
    replay = verifyProjectedLinearResidualCorrection(r.system, system);
  if (!system.certificate || !replay.certificate)
    return {
      status: 'projected-linear-query-proxy-system-withheld' as const,
      scope,
      certificate: null,
    };
  const c = system.certificate,
    A = boundedComplexRational(bits),
    f = (x: Fraction) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator }).re,
    div = (x: SignedRational, y: SignedRational) => {
      if (y.n <= 0n) throw new RangeError('Nonpositive norm denominator');
      return A.f(x.n * y.d, x.d * y.n);
    },
    ceilRoot = (x: SignedRational) => {
      if (x.n < 0n) throw new RangeError('Negative squared norm');
      const scale = 1n << BigInt(r.dyadicPrecisionBits),
        numer = x.n * scale * scale,
        den = x.d;
      let lo = 0n,
        hi = 1n;
      while (hi * hi * den < numer) hi *= 2n;
      while (lo < hi) {
        const mid = (lo + hi) >> 1n;
        if (mid * mid * den >= numer) hi = mid;
        else lo = mid + 1n;
      }
      return A.f(lo, scale);
    };
  try {
    const eps = f(r.epsilon),
      alpha = f(r.blockEncodingNormalization);
    if (eps.n <= 0n || eps.n >= eps.d || alpha.n < alpha.d)
      throw new RangeError('Require 0<epsilon<1 and alpha>=1');
    const alpha2 = A.mul(alpha, alpha),
      inv = A.mul(f(c.inverseFrobeniusNormSquared), alpha2),
      piInv = A.mul(f(c.projectedInverseFrobeniusNormSquared), alpha2),
      sol = A.normV(c.originalSolution.map(A.pc)),
      target = A.normV(c.projectedSolution.map(A.pc)),
      rhs = A.normV(r.system.rhs.map(A.pc)),
      ratio = div(sol, target),
      normTerm = ceilRoot(A.mul(piInv, ratio)),
      initialTerm = ceilRoot(div(A.mul(piInv, rhs), target)),
      inverseTerm = ceilRoot(inv),
      R = ceilRoot(ratio),
      precisionBits = (() => {
        let k = 0;
        while (eps.n << BigInt(k) < eps.d) k++;
        return k;
      })(),
      directBits = (() => {
        let k = 0;
        const numerator = ratio.n * eps.d * eps.d,
          denominator = ratio.d * eps.n * eps.n;
        while (denominator << BigInt(2 * k) < numerator) k++;
        return k;
      })(),
      additive = A.add(normTerm, A.scale(inverseTerm, BigInt(precisionBits))),
      multiplicative = A.scale(A.mul(inverseTerm, R), BigInt(directBits));
    return {
      status: 'certified-projected-linear-query-term-proxy' as const,
      scope,
      certificate: {
        modelDigest: createHash('sha256')
          .update(
            JSON.stringify([
              r,
              c.modelDigest,
              serializeSignedRational(additive),
              serializeSignedRational(multiplicative),
            ]),
          )
          .digest('hex'),
        systemProof: system,
        independentSystemReplay: replay,
        precisionBits,
        directPrecisionBits: directBits,
        solutionToTargetNormRatioUpper: serializeSignedRational(R),
        projectedAmplificationTermUpper: serializeSignedRational(normTerm),
        additiveMatrixTermUpper: serializeSignedRational(additive),
        initialStateTermUpper: serializeSignedRational(initialTerm),
        directMultiplicityTermUpper: serializeSignedRational(multiplicative),
        asymptoticConstantsSpecified: false as const,
        actualQueriesMeasured: false as const,
        hardwareSpeedupEstablished: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'projected-linear-query-proxy-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
