import {
  certifyPrimeCssWeightTwoNoiseBracket,
  type PrimeCssWeightTwoNoiseBracketRequest,
} from './prime-css-weight-two-noise-bracket.js';
import { certifyPrimeCssExactCapacity } from './prime-css-exact-code-capacity.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
export interface PrimeCssCapacityBracketCrosscheckRequest extends PrimeCssWeightTwoNoiseBracketRequest {
  readonly maxStates: number;
  readonly maxTransitions: number;
  readonly maxMassBits: number;
}
/** Independently crosscheck the exact finite homogeneous noise interval
 * against the complete aggregate code-capacity DP for the same decoder. */
export function crosscheckPrimeCssCapacityBracket(input: PrimeCssCapacityBracketCrosscheckRequest) {
  const r = structuredClone(input),
    b = certifyPrimeCssWeightTwoNoiseBracket(r);
  const scope =
    'exact-weight-two-remainder-bracket-versus-complete-declared-css-capacity-replay-not-circuit-noise' as const;
  if (b.certificate === null)
    return { status: 'bracket-withheld' as const, scope, certificate: null };
  const p = parseExactProbabilityFraction(
      r.physicalErrorRate.numerator,
      r.physicalErrorRate.denominator,
      r.maxRationalBits,
    ),
    types = r.code.prime * r.code.prime - 1;
  const identity = (p.q - p.p) * BigInt(types),
    other = p.p;
  if (identity > 1000000n || other > 1000000n)
    return { status: 'site-weight-budget-exhausted' as const, scope, certificate: null };
  const weights = [Number(identity), ...Array<number>(types).fill(Number(other))];
  const exact = certifyPrimeCssExactCapacity({
    code: r.code,
    siteWeights: Array.from({ length: r.code.physicalQudits }, () => weights),
    maxStates: r.maxStates,
    maxTransitions: r.maxTransitions,
    maxMassBits: r.maxMassBits,
    maxWeightTwoErrors: r.maxErrors,
  });
  if (exact.certificate === null || exact.certificate.weightTwoLookupFailureUpper === null)
    return { status: 'capacity-withheld' as const, scope, certificate: null };
  if (
    exact.certificate.codeDigest !== b.certificate.codeDigest ||
    exact.certificate.weightTwoLookupDigest !== b.certificate.decoderDigest
  )
    throw new Error('Capacity and bracket decoder identity mismatch');
  const bits = Math.max(r.maxMassBits, r.maxRationalBits),
    parse = (x: { numerator: string; denominator: string }) =>
      parseExactProbabilityFraction(x.numerator, x.denominator, bits);
  const lower = parse(b.certificate.failureLower),
    upper = parse(b.certificate.failureUpper),
    x = parse(exact.certificate.weightTwoLookupFailureUpper);
  if (lower.p * x.q > x.p * lower.q || x.p * upper.q > upper.p * x.q)
    throw new Error('Exact CSS decoder failure outside finite weight-two remainder bracket');
  return {
    status: 'certified-crosscheck' as const,
    scope,
    certificate: {
      bracket: b.certificate,
      capacity: exact.certificate,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
