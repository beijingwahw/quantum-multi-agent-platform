import {
  certifyPrimeCssTransversalFaultContainment,
  type PrimeCssTransversalFaultContainmentRequest,
} from './prime-css-transversal-fault-containment.js';
import {
  exactProbability,
  addExactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface PrimeCssSingleFaultRiskRequest extends PrimeCssTransversalFaultContainmentRequest {
  readonly assumption: 'independent-gate-location-weyl-fault-events-ideal-final-correction';
  readonly oneQuditGateFaultRate: Fraction;
  readonly twoQuditGateFaultRate: Fraction;
  readonly maxRationalBits: number;
}
/** With all zero- or one-location gate faults structurally correctable,
 * failure is contained in the event of at least two independent gate faults.
 * Preparation, measurement, idle and noisy correction faults are excluded. */
export function certifyPrimeCssSingleFaultRisk(input: PrimeCssSingleFaultRiskRequest) {
  const r = structuredClone(input),
    assumption: unknown = r.assumption,
    bits = r.maxRationalBits;
  if (
    assumption !== 'independent-gate-location-weyl-fault-events-ideal-final-correction' ||
    !Number.isSafeInteger(bits) ||
    bits < 1 ||
    bits > 16384
  )
    throw new RangeError('Invalid bounded prime CSS single-location risk assumption');
  const structural = certifyPrimeCssTransversalFaultContainment(r),
    scope =
      'declared-independent-gate-location-two-or-more-risk-upper-bound-ideal-endpoint-correction' as const;
  if (structural.certificate === null)
    return { status: 'containment-proof-withheld' as const, scope, certificate: null };
  const a = parseExactProbabilityFraction(
      r.oneQuditGateFaultRate.numerator,
      r.oneQuditGateFaultRate.denominator,
      bits,
    ),
    b = parseExactProbabilityFraction(
      r.twoQuditGateFaultRate.numerator,
      r.twoQuditGateFaultRate.denominator,
      bits,
    );
  const n = structural.certificate.physicalOneQuditGateLocations,
    m = structural.certificate.physicalTwoQuditGateLocations;
  const zero = exactProbability(0n, 1n, bits),
    one = exactProbability(1n, 1n, bits);
  try {
    const mul = (x: ExactProbability, y: ExactProbability) =>
      exactProbability(x.p * y.p, x.q * y.q, bits);
    const add = (x: ExactProbability, y: ExactProbability) => addExactProbability(x, y, bits);
    function pow(x: ExactProbability, k: number) {
      let v = one;
      while (k > 0) {
        if (k % 2 === 1) v = mul(v, x);
        k = Math.floor(k / 2);
        if (k > 0) x = mul(x, x);
      }
      return v;
    }
    const noA = exactProbability(a.q - a.p, a.q, bits),
      noB = exactProbability(b.q - b.p, b.q, bits);
    const allA = pow(noA, n),
      allB = pow(noB, m),
      p0 = mul(allA, allB);
    const oneOf = (rate: ExactProbability, no: ExactProbability, count: number) => {
      if (count === 0) return zero;
      const v = mul(rate, pow(no, count - 1));
      return exactProbability(v.p * BigInt(count), v.q, bits);
    };
    const p1 = add(mul(oneOf(a, noA, n), allB), mul(oneOf(b, noB, m), allA));
    const p01 = add(p0, p1),
      upper = exactProbability(p01.q - p01.p, p01.q, bits);
    return {
      status: 'certified' as const,
      scope,
      certificate: {
        programDigest: structural.certificate.programDigest,
        physicalOneQuditGateLocations: n,
        physicalTwoQuditGateLocations: m,
        zeroFaultProbability: serializeExactProbability(p0),
        oneFaultProbability: serializeExactProbability(p1),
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
