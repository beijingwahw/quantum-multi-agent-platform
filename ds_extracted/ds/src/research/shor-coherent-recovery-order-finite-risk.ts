import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  verifyShorCoherentRecoveryOrderComparison,
  type ShorCoherentRecoveryOrderComparisonReport,
} from './shor-coherent-recovery-order-comparison-replay.js';
import type { ShorCoherentRecoveryOrderComparisonRequest } from './shor-coherent-recovery-order-comparison.js';
export interface ShorCoherentRecoveryOrderFiniteRiskRequest {
  readonly comparisonRequest: ShorCoherentRecoveryOrderComparisonRequest;
  readonly comparisonProof: ShorCoherentRecoveryOrderComparisonReport;
  readonly uniformLocationFaultProbability: {
    readonly numerator: number | string;
    readonly denominator: number | string;
  };
  readonly maxIntegerBits: number;
}
/** Compare complete finite independent-location risk intervals rather than
 * just first-order slopes. For N locations, exact single-fault loss is
 * A p(1-p)^(N-1), with unknown multi-fault loss bounded by its event mass.
 * Strict ordering is established only for disjoint risk intervals. */
export function certifyShorCoherentRecoveryOrderFiniteRisk(
  input: ShorCoherentRecoveryOrderFiniteRiskRequest,
) {
  const r = structuredClone(input),
    A = boundedComplexRational(r.maxIntegerBits),
    scope = 'matched-finite-Shor-source-risk-interval-comparison' as const,
    v = verifyShorCoherentRecoveryOrderComparison(r.comparisonRequest, r.comparisonProof);
  if (!v.certificate || !r.comparisonProof.certificate)
    return {
      status: 'Shor-order-risk-comparison-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const cp = r.comparisonProof.certificate;
  if (!cp.conventionalProof.certificate || !cp.decodeFirstProof.certificate)
    return { status: 'Shor-order-risk-source-proof-withheld' as const, scope, certificate: null };
  const f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    one = A.f(1n),
    ser = serializeSignedRational;
  try {
    const p = f(r.uniformLocationFaultProbability);
    if (p.n < 0n || p.n > p.d) throw new RangeError('Invalid uniform location probability');
    const q = A.sub(one, p),
      power = (x: SignedRational, n: number) => {
        let value = one;
        for (let i = 0; i < n; i++) value = A.mul(value, x);
        return value;
      };
    const interval = (n: number, a: SignedRational) => {
      const zero = power(q, n),
        singleLocation = A.mul(p, power(q, n - 1)),
        exactOne = A.scale(singleLocation, BigInt(n)),
        multi = A.sub(A.sub(one, zero), exactOne),
        lower = A.mul(a, singleLocation),
        upper = A.add(lower, multi);
      return { n, zero, exactOne, multi, lower, upper };
    };
    const c = interval(
        cp.conventionalProof.certificate.recoveryFaultRows.length,
        f(v.certificate.conventionalUniformFaultCoefficient),
      ),
      d = interval(
        cp.decodeFirstProof.certificate.recoveryFaultRows.length,
        f(v.certificate.decodeFirstUniformFaultCoefficient),
      ),
      cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
      summarize = (x: ReturnType<typeof interval>) => ({
        locations: x.n,
        zeroFaultProbability: ser(x.zero),
        exactlyOneFaultProbability: ser(x.exactOne),
        multipleFaultProbability: ser(x.multi),
        logicalInfidelityLower: ser(x.lower),
        logicalInfidelityUpper: ser(x.upper),
      }),
      ordering =
        cmp(d.upper, c.lower) < 0n
          ? ('decode-first-strictly-lower' as const)
          : cmp(c.upper, d.lower) < 0n
            ? ('conventional-strictly-lower' as const)
            : ('intervals-overlap' as const);
    return {
      status: 'certified-matched-Shor-finite-risk-comparison' as const,
      scope,
      certificate: {
        conventional: summarize(c),
        decodeFirst: summarize(d),
        ordering,
        hardwareRiskMeasured: false as const,
        multipleFaultResponsesEvaluated: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Shor-order-finite-risk-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
