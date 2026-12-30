import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
} from './exact-probability.js';
import { rmAcceptanceOnlyErrorUpperBound } from './heterogeneous-rm-distillation.js';
import { invertExactBinomialLowerBracket } from './exact-binomial-confidence.js';

export interface RmAcceptanceConfidenceRequest {
  readonly attempts: number;
  readonly passed: number;
  readonly alpha: { readonly numerator: number | string; readonly denominator: number | string };
  readonly precisionBits: number;
  readonly maxIntegerBits: number;
  readonly maxWork: number;
  readonly assumptions: {
    readonly attemptCountFixed: boolean;
    readonly allAttemptsRecorded: boolean;
    readonly independentStationaryBlocks: boolean;
    readonly idealIndependentInputPhaseErrors: boolean;
  };
}

/** Outward dyadic lower bracket of the one-sided exact binomial
 * Clopper-Pearson endpoint. Compose only under the declared ideal RM
 * phase-error/statistical assumptions, never from a pass fraction alone. */
export function certifyRmAcceptanceConfidence(r: RmAcceptanceConfidenceRequest) {
  const M = r.attempts,
    x = r.passed,
    b = r.precisionBits;
  const safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(M, 1, 2048) ||
    !safe(x, 0, M) ||
    !safe(b, 8, 64) ||
    !safe(r.maxIntegerBits, 1, 65536) ||
    !safe(r.maxWork, 1, 5000000)
  )
    throw new RangeError('Invalid bounded RM acceptance confidence request');
  const alpha = parseExactProbabilityFraction(
    r.alpha.numerator,
    r.alpha.denominator,
    r.maxIntegerBits,
  );
  if (alpha.p === 0n || alpha.p >= alpha.q)
    throw new RangeError('Invalid confidence failure probability');
  const scope =
    'conditional-one-sided-exact-binomial-rm-acceptance-confidence-not-physical-model-validation' as const;
  const explicitlyTrue = (v: unknown) => v === true;
  const a = r.assumptions;
  if (
    !explicitlyTrue(a.attemptCountFixed) ||
    !explicitlyTrue(a.allAttemptsRecorded) ||
    !explicitlyTrue(a.independentStationaryBlocks) ||
    !explicitlyTrue(a.idealIndependentInputPhaseErrors)
  )
    return { status: 'assumptions-not-established' as const, scope, certificate: null };
  const bracket = invertExactBinomialLowerBracket(M, x, alpha, b, r.maxIntegerBits, r.maxWork);
  if (bracket === null)
    return { status: 'confidence-budget-exhausted' as const, scope, certificate: null };
  const { lower: lo, adjacentUpper: hi, denominator: S, requiredWork } = bracket;
  const lower = serializeExactProbability(exactProbability(lo, S, r.maxIntegerBits));
  const upper = rmAcceptanceOnlyErrorUpperBound(lower, Math.max(32, b)).upper;
  return {
    status: 'certified' as const,
    scope,
    certificate: {
      attempts: M,
      passed: x,
      confidenceFailure: serializeExactProbability(alpha),
      acceptanceLower: lower,
      dyadicBracket: {
        lowerNumerator: lo.toString(),
        upperNumerator: (x === 0 ? 0n : hi).toString(),
        denominator: S.toString(),
      },
      lowerTail:
        bracket.lowerTailNumerator === null
          ? null
          : serializeExactProbability(
              exactProbability(
                bracket.lowerTailNumerator,
                bracket.tailDenominator,
                r.maxIntegerBits,
              ),
            ),
      nextTail:
        bracket.upperTailNumerator === null
          ? null
          : serializeExactProbability(
              exactProbability(
                bracket.upperTailNumerator,
                bracket.tailDenominator,
                r.maxIntegerBits,
              ),
            ),
      conditionalLogicalErrorUpper: upper,
      requiredWork,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
