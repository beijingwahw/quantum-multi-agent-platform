import {
  certifyPrimeCssTransversalFaultContainment,
  type PrimeCssTransversalFaultContainmentRequest,
} from './prime-css-transversal-fault-containment.js';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
} from './exact-probability.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface PrimeCssMarginalFaultRiskRequest extends PrimeCssTransversalFaultContainmentRequest {
  readonly assumption: 'marginal-gate-location-weyl-fault-rates-arbitrary-dependence-ideal-final-correction';
  readonly oneQuditGateFaultRateUpper: Fraction;
  readonly twoQuditGateFaultRateUpper: Fraction;
  readonly maxRationalBits: number;
}
/** Without independent gate faults, P(two or more) <= E[count]/2.
 * Also, any two-fault event contains at least one fault outside any single
 * chosen gate; remove the largest declared marginal before union bounding. */
export function certifyPrimeCssMarginalFaultRisk(input: PrimeCssMarginalFaultRiskRequest) {
  const r = structuredClone(input),
    assumption: unknown = r.assumption,
    bits = r.maxRationalBits;
  if (
    assumption !==
      'marginal-gate-location-weyl-fault-rates-arbitrary-dependence-ideal-final-correction' ||
    !Number.isSafeInteger(bits) ||
    bits < 1 ||
    bits > 16384
  )
    throw new RangeError('Invalid bounded prime CSS marginal fault assumption');
  const proof = certifyPrimeCssTransversalFaultContainment(r),
    scope =
      'dependence-agnostic-declared-gate-location-marginal-two-fault-upper-risk-bound' as const;
  if (proof.certificate === null)
    return { status: 'containment-proof-withheld' as const, scope, certificate: null };
  const a = parseExactProbabilityFraction(
      r.oneQuditGateFaultRateUpper.numerator,
      r.oneQuditGateFaultRateUpper.denominator,
      bits,
    ),
    b = parseExactProbabilityFraction(
      r.twoQuditGateFaultRateUpper.numerator,
      r.twoQuditGateFaultRateUpper.denominator,
      bits,
    );
  const n = proof.certificate.physicalOneQuditGateLocations,
    m = proof.certificate.physicalTwoQuditGateLocations,
    d = a.q * b.q;
  const x = a.p * b.q,
    y = b.p * a.q,
    total = BigInt(n) * x + BigInt(m) * y;
  const largest = n === 0 ? (m === 0 ? 0n : y) : m === 0 ? x : x > y ? x : y;
  const bounded = (num: bigint, den: bigint) =>
    num >= den ? exactProbability(1n, 1n, bits) : exactProbability(num, den, bits);
  try {
    const count = bounded(total, 2n * d),
      outside = bounded(total - largest, d);
    const upper = count.p * outside.q <= outside.p * count.q ? count : outside;
    return {
      status: 'certified' as const,
      scope,
      certificate: {
        programDigest: proof.certificate.programDigest,
        physicalOneQuditGateLocations: n,
        physicalTwoQuditGateLocations: m,
        countMomentUpper: serializeExactProbability(count),
        outsideLargestMarginalUnionUpper: serializeExactProbability(outside),
        logicalFailureUpper: serializeExactProbability(upper),
        idealFinalCorrectionRequired: true as const,
        fullFaultToleranceClaimAllowed: false as const,
        empiricalHardwareClaimAllowed: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('rational bit budget exceeded'))
      return { status: 'rational-budget-exhausted' as const, scope, certificate: null };
    throw e;
  }
}
