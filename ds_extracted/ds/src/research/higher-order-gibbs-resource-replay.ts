import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyGibbsChebyshevPolynomial } from './gibbs-chebyshev-certificate-replay.js';
import type {
  HigherOrderGibbsResourceRequest,
  planHigherOrderGibbsResource,
} from './gibbs-chebyshev-certificate.js';
export type HigherOrderGibbsResourceReport = ReturnType<typeof planHigherOrderGibbsResource>;
/** Verify canonical Pauli-LCU normalization, independent polynomial
 * certificate, ideal width and purification success/trace-distance
 * resource bounds. No state preparation or physical gate realization. */
export function verifyHigherOrderGibbsResource(
  input: HigherOrderGibbsResourceRequest,
  claimed: HigherOrderGibbsResourceReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    A = boundedComplexRational(r.maxIntegerBits),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!Number.isSafeInteger(r.qubits) || r.qubits < 1 || r.qubits > 64 || r.terms.length > 4096)
    throw new RangeError('Invalid bounded Gibbs resource replay');
  const beta = f(r.inverseTemperature);
  if (beta.n < 0n) throw new RangeError('Negative inverse temperature');
  try {
    const table = new Map<string, SignedRational>();
    for (const t of r.terms) {
      if (t.pauli.length !== r.qubits || !/^[IXYZ]+$/.test(t.pauli))
        throw new RangeError('Invalid Hermitian Pauli string');
      table.set(t.pauli, A.add(table.get(t.pauli) ?? A.f(0n), f(t.coefficient)));
    }
    const identity = 'I'.repeat(r.qubits),
      shift = table.get(identity) ?? A.f(0n);
    table.delete(identity);
    const entries = [...table]
        .filter(([, x]) => x.n !== 0n)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
      alpha = entries.reduce((s, [, x]) => A.add(s, x.n < 0n ? A.neg(x) : x), A.f(0n)),
      tau = A.scale(A.mul(beta, alpha), 1n, 2n),
      pol = verifyGibbsChebyshevPolynomial(
        {
          tau: serializeSignedRational(tau),
          tolerance: r.tolerance,
          maxPoissonOrder: r.maxPoissonOrder,
          maxPolynomialDegree: r.maxPolynomialDegree,
          maxIntegerBits: r.maxIntegerBits,
        },
        p.polynomial,
      );
    if (!pol.certificate) return mismatch('polynomial proof withheld');
    let choices = 1,
      ancillas = 0;
    while (choices < entries.length) {
      choices *= 2;
      ancillas++;
    }
    const resources = {
        lcuTerms: entries.length,
        lcuAncillas: ancillas,
        systemQubits: r.qubits,
        purificationQubits: r.qubits,
        signalAncillas: tau.n === 0n ? 0 : 1,
        idealWidth: 2 * r.qubits + (tau.n === 0n ? 0 : ancillas + 1),
        maxInteractionOrder: entries.reduce(
          (a, [w]) => Math.max(a, [...w].filter((x) => x !== 'I').length),
          0,
        ),
        modeledSignalQueries: pol.certificate.degree,
      },
      canonicalTerms = entries.map(([pauli, x]) => ({
        pauli,
        coefficient: serializeSignedRational(x),
      }));
    let success = null,
      attempts = null,
      distance = null;
    if (pol.certificate.expUpper !== null && !Object.is(pol.certificate.uniformError, null)) {
      const upper = f(pol.certificate.expUpper),
        error = f(pol.certificate.uniformError),
        amplitude = A.sub(A.f(upper.d, upper.n), error),
        lower = amplitude.n > 0n ? A.mul(amplitude, amplitude) : A.f(0n);
      success = serializeSignedRational(lower);
      if (lower.n > 0n) {
        attempts = serializeSignedRational(A.f(lower.d, lower.n));
        const trace = A.scale(A.mul(error, upper), 2n);
        distance = serializeSignedRational(trace.n > trace.d ? A.f(1n) : trace);
      }
    }
    if (
      JSON.stringify([
        p.resources,
        p.identityShift,
        p.alpha,
        p.tau,
        p.canonicalTerms,
        p.successProbabilityLower,
        p.expectedAttemptsUpper,
        p.normalizedTraceDistanceUpper,
      ]) !==
      JSON.stringify([
        resources,
        serializeSignedRational(shift),
        serializeSignedRational(alpha),
        serializeSignedRational(tau),
        canonicalTerms,
        success,
        attempts,
        distance,
      ])
    )
      return mismatch('LCU resources or normalized state bounds differ');
    return {
      status: 'verified-higher-order-Gibbs-resource' as const,
      certificate: {
        resources,
        polynomialCertified: pol.certificate.polynomialCertified,
        successProbabilityLower: success,
        expectedAttemptsUpper: attempts,
        normalizedTraceDistanceUpper: distance,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'higher-order-Gibbs-resource-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
