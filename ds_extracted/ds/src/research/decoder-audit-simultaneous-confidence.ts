import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
import { invertExactBinomialLowerBracket } from './exact-binomial-confidence.js';
type Fraction = { readonly numerator: number | string; readonly denominator: number | string };
export interface DecoderAuditSimultaneousConfidenceRequest {
  readonly planDigest: string;
  readonly samplingModel: 'fixed-iid-simulated-faults-frozen-plan';
  readonly attemptedShots: number;
  readonly failures: number;
  readonly markedFailures: number;
  readonly gridBits: number;
  readonly alphaDecoderUpper: Fraction;
  readonly alphaOptimalLower: Fraction;
  readonly alphaConditionalHeadroom: Fraction;
  readonly maximumFamilyAlpha: Fraction;
  readonly maxIntegerBits: number;
  readonly maxWork: number;
}

/** QEDO fixed-plan simultaneous confidence: marks lower-bound optimal
 * failures, observed decoder failures upper-bound them, and conditional
 * unmarked failures bound headroom. Bonferroni combines distinct endpoints;
 * no independence between these statistics is needed. */
export function boundDecoderAuditSimultaneousConfidence(
  r: DecoderAuditSimultaneousConfidenceRequest,
) {
  const n = r.attemptedShots,
    f = r.failures,
    m = r.markedFailures,
    b = r.gridBits,
    bits = r.maxIntegerBits;
  const safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  const model: unknown = r.samplingModel;
  if (
    model !== 'fixed-iid-simulated-faults-frozen-plan' ||
    typeof r.planDigest !== 'string' ||
    !/^[a-f0-9]{64}$/.test(r.planDigest) ||
    !safe(n, 1, 2048) ||
    !safe(f, 0, n) ||
    !safe(m, 0, f) ||
    !safe(b, 8, 64) ||
    !safe(bits, 1, 65536) ||
    !safe(r.maxWork, 1, 5000000)
  )
    throw new RangeError('Invalid bounded simultaneous decoder audit');
  const parse = (x: Fraction) => parseExactProbabilityFraction(x.numerator, x.denominator, bits);
  const family = parse(r.maximumFamilyAlpha),
    allocations = [
      parse(r.alphaDecoderUpper),
      parse(r.alphaOptimalLower),
      parse(r.alphaConditionalHeadroom),
    ];
  if (family.p <= 0n || family.p >= family.q || allocations.some((x) => x.p <= 0n || x.p >= x.q))
    throw new RangeError('Invalid simultaneous decoder confidence allocation');
  let alpha = exactProbability(0n, 1n, bits);
  for (const x of allocations) {
    const p = alpha.p * x.q + x.p * alpha.q,
      q = alpha.q * x.q;
    if (p * family.q > family.p * q)
      throw new RangeError('Decoder audit confidence allocations exceed family budget');
    alpha = exactProbability(p, q, bits);
  }
  const scope =
    'simultaneous-declared-iid-frozen-plan-decoder-headroom-and-optimal-error-interval-not-model-validation' as const;
  let work = 0;
  const invert = (N: number, X: number, a: ExactProbability) => {
    if (work === r.maxWork) return null;
    const bracket = invertExactBinomialLowerBracket(N, X, a, b, bits, r.maxWork - work);
    if (bracket !== null) work += bracket.requiredWork;
    return bracket;
  };
  const rComplement = invert(n, n - f, allocations[0]!),
    marked = invert(n, m, allocations[1]!);
  const conditional = f === 0 ? null : invert(f, m, allocations[2]!);
  if (rComplement === null || marked === null || (f > 0 && conditional === null))
    return { status: 'confidence-budget-exhausted' as const, scope, certificate: null };
  const decoderUpper = exactProbability(
    rComplement.denominator - rComplement.lower,
    rComplement.denominator,
    bits,
  );
  const optimalLower = exactProbability(marked.lower, marked.denominator, bits);
  const conditionalUpper =
    conditional === null
      ? exactProbability(1n, 1n, bits)
      : exactProbability(
          conditional.denominator - conditional.lower,
          conditional.denominator,
          bits,
        );
  if (optimalLower.p * decoderUpper.q > decoderUpper.p * optimalLower.q)
    throw new Error('Simultaneous decoder optimal-rate interval inconsistent');
  const ratio =
    decoderUpper.p === 0n
      ? exactProbability(1n, 1n, bits)
      : exactProbability(
          decoderUpper.p * optimalLower.q - optimalLower.p * decoderUpper.q,
          decoderUpper.p * optimalLower.q,
          bits,
        );
  const headroom =
    ratio.p * conditionalUpper.q <= conditionalUpper.p * ratio.q ? ratio : conditionalUpper;
  return {
    status: 'certified' as const,
    scope,
    certificate: {
      planDigest: r.planDigest,
      shots: n,
      failures: f,
      markedFailures: m,
      work,
      simultaneousConfidenceLower: serializeExactProbability(
        exactProbability(alpha.q - alpha.p, alpha.q, bits),
      ),
      decoderLogicalErrorUpper: serializeExactProbability(decoderUpper),
      optimalLogicalErrorInterval: {
        lower: serializeExactProbability(optimalLower),
        upper: serializeExactProbability(decoderUpper),
      },
      conditionalHeadroomUpper: serializeExactProbability(conditionalUpper),
      ratioHeadroomUpper: serializeExactProbability(ratio),
      headroomUpper: serializeExactProbability(headroom),
      headroomDefinedForPositiveDecoderError: true as const,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
