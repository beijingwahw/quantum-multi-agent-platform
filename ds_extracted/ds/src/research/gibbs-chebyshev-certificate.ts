import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';

interface RationalInput {
  readonly numerator: number | string;
  readonly denominator: number | string;
}
export interface GibbsChebyshevRequest {
  /** tau = beta*alpha/2 for shifted exp[-tau(1+x)], x in [-1,1]. */
  readonly tau: RationalInput;
  readonly tolerance: RationalInput;
  readonly maxPoissonOrder: number;
  readonly maxPolynomialDegree: number;
  readonly maxIntegerBits: number;
}
function parse(A: ReturnType<typeof boundedComplexRational>, v: RationalInput) {
  return A.pc({ realNumerator: v.numerator, imaginaryNumerator: 0, denominator: v.denominator }).re;
}
const le = (a: SignedRational, b: SignedRational) => a.n * b.d <= b.n * a.d;
const int = (v: number, min: number, max: number) =>
  Number.isSafeInteger(v) && v >= min && v <= max;
/** Exact positive-coefficient construction for GQET Gibbs amplitudes
 * (arXiv:2612.46871v1 Sec II.2). Expand exp(tau*cos(theta)) by its Poisson-
 * weighted binomial walks, retain a bounded Chebyshev prefix, and normalize
 * by a rational upper bound on exp(tau). Signed Chebyshev coefficients then
 * have absolute sum <=1, sufficient for the unit-circle GQSP constraint.
 * Their omitted L1 mass is the exact uniform error, attained at x=-1.
 * No GQSP angle synthesis or optimal asymptotic degree claim.
 */
export function certifyGibbsChebyshevPolynomial(request: GibbsChebyshevRequest) {
  const A = boundedComplexRational(request.maxIntegerBits),
    tau = parse(A, request.tau),
    eps = parse(A, request.tolerance);
  const zero = A.f(0n),
    one = A.f(1n);
  if (
    tau.n < 0n ||
    !le(tau, A.f(32n)) ||
    eps.n <= 0n ||
    !le(eps, one) ||
    !int(request.maxPoissonOrder, 0, 160) ||
    !int(request.maxPolynomialDegree, 0, request.maxPoissonOrder)
  )
    throw new RangeError('Invalid bounded Gibbs polynomial request');
  const M = request.maxPoissonOrder,
    cap = request.maxPolynomialDegree;
  const ser = serializeSignedRational;
  if (!le(tau, A.f(BigInt(M + 1))))
    return {
      status: 'normalization-order-insufficient' as const,
      degree: null,
      coefficients: [],
      uniformError: null,
      coefficientL1: null,
      expUpper: null,
    };
  const divide = (a: SignedRational, b: SignedRational) => {
    if (b.n <= 0n) throw new Error('Nonpositive Gibbs normalization');
    return A.f(a.n * b.d, a.d * b.n);
  };
  let poisson = one,
    sum = zero;
  const coefficient = Array<SignedRational>(cap + 1).fill(zero);
  for (let m = 0; m <= M; m++) {
    sum = A.add(sum, poisson);
    // For x=cos(theta), x^m is the characteristic function of m
    // symmetric +/-1 steps. Positive frequencies get two equal masses.
    let binomial = 1n;
    for (let j = 0; j <= Math.floor(m / 2); j++) {
      const degree = m - 2 * j;
      if (degree <= cap) {
        const multiplicity = degree === 0 ? 1n : 2n;
        coefficient[degree] = A.add(
          coefficient[degree]!,
          A.scale(poisson, multiplicity * binomial, 1n << BigInt(m)),
        );
      }
      binomial = (binomial * BigInt(m - j)) / BigInt(j + 1);
    }
    poisson = A.scale(A.mul(poisson, tau), 1n, BigInt(m + 1));
  }
  // poisson is tau^(M+1)/(M+1)!; subsequent term ratios are <=tau/(M+2)<1.
  const ratio = A.scale(tau, 1n, BigInt(M + 2));
  const tail = divide(poisson, A.sub(one, ratio));
  const expUpper = A.add(sum, tail);
  const masses = coefficient.map((v) => divide(v, expUpper));
  let retained = zero,
    degree = cap,
    met = false;
  for (let k = 0; k <= cap; k++) {
    retained = A.add(retained, masses[k]!);
    if (le(A.sub(one, retained), eps)) {
      degree = k;
      met = true;
      break;
    }
  }
  const error = A.sub(one, retained);
  if (error.n < 0n) throw new Error('Gibbs Chebyshev mass invariant');
  return {
    status: met ? ('certified' as const) : ('degree-budget-exhausted' as const),
    degree,
    coefficients: masses.slice(0, degree + 1).map((v, i) => ser(i % 2 === 0 ? v : A.neg(v))),
    uniformError: ser(error),
    coefficientL1: ser(retained),
    expUpper: ser(expUpper),
  };
}
export interface HigherOrderGibbsResourceRequest {
  readonly qubits: number;
  readonly terms: ReadonlyArray<{ readonly pauli: string; readonly coefficient: RationalInput }>;
  readonly inverseTemperature: RationalInput;
  readonly tolerance: RationalInput;
  readonly maxPoissonOrder: number;
  readonly maxPolynomialDegree: number;
  readonly maxIntegerBits: number;
}
/** Pauli-LCU normalization and purification resource ledger. Identity
 * coefficients can be removed from a normalized Gibbs state. For the
 * resulting traceless Hamiltonian, Jensen gives the true shifted-filter
 * purification amplitude >= exp(-tau), improving its uniform spectral floor.
 */
export function planHigherOrderGibbsResource(request: HigherOrderGibbsResourceRequest) {
  if (!int(request.qubits, 1, 64) || request.terms.length > 4096)
    throw new RangeError('Invalid bounded Pauli Gibbs input');
  const A = boundedComplexRational(request.maxIntegerBits),
    zero = A.f(0n),
    one = A.f(1n),
    ser = serializeSignedRational;
  const beta = parse(A, request.inverseTemperature);
  if (beta.n < 0n) throw new RangeError('Negative inverse temperature outside this Gibbs model');
  const terms = new Map<string, SignedRational>();
  for (const term of request.terms) {
    if (term.pauli.length !== request.qubits || /[^IXYZ]/.test(term.pauli))
      throw new RangeError('Invalid Hermitian Pauli string');
    terms.set(term.pauli, A.add(terms.get(term.pauli) ?? zero, parse(A, term.coefficient)));
  }
  const identity = 'I'.repeat(request.qubits),
    identityShift = terms.get(identity) ?? zero;
  terms.delete(identity);
  const retained = [...terms]
    .filter(([, v]) => v.n !== 0n)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const alpha = retained.reduce((sum, [, v]) => A.add(sum, v.n < 0n ? A.neg(v) : v), zero);
  const tau = A.scale(A.mul(beta, alpha), 1n, 2n);
  const polynomial = certifyGibbsChebyshevPolynomial({
    tau: ser(tau),
    tolerance: request.tolerance,
    maxPoissonOrder: request.maxPoissonOrder,
    maxPolynomialDegree: request.maxPolynomialDegree,
    maxIntegerBits: request.maxIntegerBits,
  });
  const lcuAncillas = retained.length > 0 ? Math.ceil(Math.log2(retained.length)) : 0;
  const maxInteractionOrder = retained.reduce(
    (max, [p]) => Math.max(max, [...p].filter((x) => x !== 'I').length),
    0,
  );
  const canonicalTerms = retained.map(([pauli, coefficient]) => ({
    pauli,
    coefficient: ser(coefficient),
  }));
  const resources = {
    lcuTerms: retained.length,
    lcuAncillas,
    systemQubits: request.qubits,
    purificationQubits: request.qubits,
    signalAncillas: tau.n === 0n ? 0 : 1,
    idealWidth: 2 * request.qubits + (tau.n === 0n ? 0 : lcuAncillas + 1),
    maxInteractionOrder,
    modeledSignalQueries: polynomial.degree,
  };
  if (polynomial.expUpper === null) {
    return {
      polynomial,
      resources,
      identityShift: ser(identityShift),
      alpha: ser(alpha),
      tau: ser(tau),
      canonicalTerms,
      successProbabilityLower: null,
      expectedAttemptsUpper: null,
      normalizedTraceDistanceUpper: null,
    };
  }
  const expUpper = parse(A, polynomial.expUpper),
    error = parse(A, polynomial.uniformError);
  const trueAmplitudeLower = A.f(expUpper.d, expUpper.n);
  const possibleAmplitude = A.sub(trueAmplitudeLower, error);
  const lower = possibleAmplitude.n > 0n ? A.mul(possibleAmplitude, possibleAmplitude) : zero;
  const trace = A.scale(A.mul(error, expUpper), 2n);
  return {
    polynomial,
    resources,
    identityShift: ser(identityShift),
    alpha: ser(alpha),
    tau: ser(tau),
    canonicalTerms,
    successProbabilityLower: ser(lower),
    expectedAttemptsUpper: lower.n > 0n ? ser(A.f(lower.d, lower.n)) : null,
    normalizedTraceDistanceUpper: lower.n > 0n ? ser(le(trace, one) ? trace : one) : null,
  };
}
