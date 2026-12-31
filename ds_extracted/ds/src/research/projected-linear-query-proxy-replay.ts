import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyProjectedLinearResidualCorrection } from './projected-linear-residual-correction-replay.js';
import type {
  certifyProjectedLinearQueryProxy,
  ProjectedLinearQueryProxyRequest,
} from './projected-linear-query-proxy.js';
export type ProjectedLinearQueryProxyReport = ReturnType<typeof certifyProjectedLinearQueryProxy>;
/** Independently validate every dyadic root bound by squared inequalities
 * and grid minimality, and precision bit counts by their exact dyadic
 * brackets. Do not re-run the producer's root-search algorithm. */
export function verifyProjectedLinearQueryProxy(
  input: ProjectedLinearQueryProxyRequest,
  claimed: ProjectedLinearQueryProxyReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    bits = r.system.maxIntegerBits;
  if (
    !Number.isSafeInteger(r.dyadicPrecisionBits) ||
    r.dyadicPrecisionBits < 0 ||
    r.dyadicPrecisionBits > 64
  )
    throw new RangeError('Invalid query proxy replay precision');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    A = boundedComplexRational(bits),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    v = verifyProjectedLinearResidualCorrection(r.system, c.systemProof);
  if (!v.certificate || Object.is(c.systemProof.certificate, null))
    return { status: 'query-proxy-system-replay-withheld' as const, certificate: null };
  try {
    const s = c.systemProof.certificate,
      f = (x: { numerator: string; denominator: string }) =>
        A.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator })
          .re,
      eps = f(r.epsilon),
      alpha = f(r.blockEncodingNormalization),
      a2 = A.mul(alpha, alpha),
      div = (a: SignedRational, b: SignedRational) => A.f(a.n * b.d, a.d * b.n),
      sol = A.normV(s.originalSolution.map(A.pc)),
      target = A.normV(s.projectedSolution.map(A.pc)),
      rhs = A.normV(r.system.rhs.map(A.pc)),
      ratio = div(sol, target),
      inv = A.mul(f(s.inverseFrobeniusNormSquared), a2),
      piInv = A.mul(f(s.projectedInverseFrobeniusNormSquared), a2),
      projected = f(c.projectedAmplificationTermUpper),
      initial = f(c.initialStateTermUpper),
      R = f(c.solutionToTargetNormRatioUpper),
      additive = f(c.additiveMatrixTermUpper),
      direct = f(c.directMultiplicityTermUpper);
    if (eps.n <= 0n || eps.n >= eps.d || alpha.n < alpha.d)
      throw new RangeError('Invalid query proxy parameters');
    const k = c.precisionBits,
      K = c.directPrecisionBits;
    if (
      !Number.isSafeInteger(k) ||
      k < 1 ||
      k > 2 * bits ||
      !Number.isSafeInteger(K) ||
      K < 1 ||
      K > 3 * bits
    )
      return mismatch('invalid precision exponent');
    if (eps.n << BigInt(k) < eps.d || eps.n << BigInt(k - 1) >= eps.d)
      return mismatch('precision bits not minimal');
    const n = ratio.n * eps.d * eps.d,
      d = ratio.d * eps.n * eps.n;
    if (d << BigInt(2 * K) < n || d << BigInt(2 * (K - 1)) >= n)
      return mismatch('direct projection precision bits not minimal');
    const inverseTerm = A.scale(A.sub(additive, projected), 1n, BigInt(k)),
      grid = 1n << BigInt(r.dyadicPrecisionBits);
    function validateRoot(root: SignedRational, squared: SignedRational) {
      if (root.n < 0n || squared.n < 0n || (root.n * grid) % root.d !== 0n) return false;
      const q = (root.n * grid) / root.d,
        den = grid * grid;
      return (
        q * q * squared.d >= squared.n * den &&
        (q === 0n || (q - 1n) * (q - 1n) * squared.d < squared.n * den)
      );
    }
    if (
      !validateRoot(R, ratio) ||
      !validateRoot(projected, A.mul(piInv, ratio)) ||
      !validateRoot(initial, div(A.mul(piInv, rhs), target)) ||
      !validateRoot(inverseTerm, inv)
    )
      return mismatch('rounded root bounds not minimal on the declared dyadic grid');
    const expectedDirect = A.scale(A.mul(inverseTerm, R), BigInt(K)),
      digest = createHash('sha256')
        .update(
          JSON.stringify([
            r,
            s.modelDigest,
            serializeSignedRational(additive),
            serializeSignedRational(expectedDirect),
          ]),
        )
        .digest('hex');
    if (
      JSON.stringify([
        c.modelDigest,
        c.independentSystemReplay,
        serializeSignedRational(direct),
        c.asymptoticConstantsSpecified,
        c.actualQueriesMeasured,
        c.hardwareSpeedupEstablished,
      ]) !==
      JSON.stringify([digest, v, serializeSignedRational(expectedDirect), false, false, false])
    )
      return mismatch('query proxy term identity or scope differs');
    return {
      status: 'verified-projected-linear-query-term-proxy' as const,
      certificate: {
        modelDigest: digest,
        additiveMatrixTermUpper: serializeSignedRational(additive),
        directMultiplicityTermUpper: serializeSignedRational(direct),
        actualQueriesMeasured: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return { status: 'query-proxy-replay-integer-budget-exhausted' as const, certificate: null };
    throw e;
  }
}
