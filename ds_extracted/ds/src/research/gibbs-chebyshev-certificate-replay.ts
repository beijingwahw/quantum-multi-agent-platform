import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import type {
  GibbsChebyshevRequest,
  certifyGibbsChebyshevPolynomial,
} from './gibbs-chebyshev-certificate.js';
export type GibbsChebyshevReport = ReturnType<typeof certifyGibbsChebyshevPolynomial>;
/** Independently reconstruct symmetric walk coefficient masses using
 * the nearest-neighbor recurrence instead of closed binomial counts.
 * Verify rational exponential tail bound, first qualifying degree,
 * signs, L1 and uniform error. No signal phase synthesis is claimed. */
export function verifyGibbsChebyshevPolynomial(
  input: GibbsChebyshevRequest,
  claimed: GibbsChebyshevReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    A = boundedComplexRational(r.maxIntegerBits),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    tau = f(r.tau),
    eps = f(r.tolerance),
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    M = r.maxPoissonOrder,
    cap = r.maxPolynomialDegree;
  if (
    tau.n < 0n ||
    cmp(tau, A.f(32n)) > 0n ||
    eps.n <= 0n ||
    eps.n > eps.d ||
    !safe(M, 0, 160) ||
    !safe(cap, 0, M)
  )
    throw new RangeError('Invalid bounded Gibbs replay');
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (cmp(tau, A.f(BigInt(M + 1))) > 0n) {
    if (
      JSON.stringify([
        p.status,
        p.degree,
        p.coefficients,
        p.uniformError,
        p.coefficientL1,
        p.expUpper,
      ]) !== JSON.stringify(['normalization-order-insufficient', null, [], null, null, null])
    )
      return mismatch('normalization cap status differs');
    return {
      status: 'verified-Gibbs-Chebyshev-polynomial' as const,
      certificate: {
        polynomialCertified: false,
        degree: null,
        uniformError: null,
        coefficientL1: null,
        expUpper: null,
        hardwareExecuted: false as const,
      },
    };
  }
  try {
    let mass = A.f(1n),
      sum = A.f(0n),
      walk = new Map<number, bigint>([[0, 1n]]);
    const coefficients = Array.from({ length: cap + 1 }, () => A.f(0n)),
      divide = (x: SignedRational, y: SignedRational) => A.f(x.n * y.d, x.d * y.n);
    for (let m = 0; m <= M; m++) {
      sum = A.add(sum, mass);
      const next = new Map<number, bigint>(),
        den = 1n << BigInt(m);
      for (const [k, count] of walk) {
        if (Math.abs(k) <= cap)
          coefficients[Math.abs(k)] = A.add(coefficients[Math.abs(k)]!, A.scale(mass, count, den));
        next.set(k - 1, (next.get(k - 1) ?? 0n) + count);
        next.set(k + 1, (next.get(k + 1) ?? 0n) + count);
      }
      walk = next;
      mass = A.scale(A.mul(mass, tau), 1n, BigInt(m + 1));
    }
    const expUpper = A.add(sum, divide(mass, A.sub(A.f(1n), A.scale(tau, 1n, BigInt(M + 2))))),
      normalized = coefficients.map((x) => divide(x, expUpper));
    let retained = A.f(0n),
      degree = cap,
      certified = false;
    for (let i = 0; i <= cap; i++) {
      retained = A.add(retained, normalized[i]!);
      if (cmp(A.sub(A.f(1n), retained), eps) <= 0n) {
        degree = i;
        certified = true;
        break;
      }
    }
    const error = A.sub(A.f(1n), retained),
      wire = normalized
        .slice(0, degree + 1)
        .map((x, i) => serializeSignedRational(i % 2 === 0 ? x : A.neg(x))),
      u = serializeSignedRational(expUpper),
      e = serializeSignedRational(error),
      l1 = serializeSignedRational(retained);
    if (
      JSON.stringify([
        p.status,
        p.degree,
        p.coefficients,
        p.uniformError,
        p.coefficientL1,
        p.expUpper,
      ]) !==
      JSON.stringify([certified ? 'certified' : 'degree-budget-exhausted', degree, wire, e, l1, u])
    )
      return mismatch('walk masses, degree, error or normalization differs');
    return {
      status: 'verified-Gibbs-Chebyshev-polynomial' as const,
      certificate: {
        polynomialCertified: certified,
        degree,
        uniformError: e,
        coefficientL1: l1,
        expUpper: u,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Gibbs-Chebyshev-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
