import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
} from './exact-probability.js';
import { rmAcceptanceOnlyErrorUpperBound } from './heterogeneous-rm-distillation.js';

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
  const requiredWork = x === 0 ? 0 : (b + 2) * (M - x + 2) + M;
  const intermediateBits =
    M * b + Math.max(alpha.q.toString(2).length, b + Math.ceil(Math.log2(M + 1)) + 2) + 2;
  if (requiredWork > r.maxWork || intermediateBits > r.maxIntegerBits)
    return { status: 'confidence-budget-exhausted' as const, scope, certificate: null };
  const S = 1n << BigInt(b),
    den = S ** BigInt(M);
  let choose = 1n;
  for (let j = 1; j <= x; j++) choose = (choose * BigInt(M - j + 1)) / BigInt(j);
  const tail = (k: bigint) => {
    if (k === 0n) return x === 0 ? den : 0n;
    if (k === S || x === 0) return den;
    let term = choose * k ** BigInt(x) * (S - k) ** BigInt(M - x),
      sum = term;
    for (let j = x; j < M; j++) {
      const product = term * BigInt(M - j) * k,
        divisor = BigInt(j + 1) * (S - k);
      if (product % divisor !== 0n) throw new Error('Binomial tail exact recurrence invariant');
      term = product / divisor;
      sum += term;
    }
    return sum;
  };
  let lo = 0n,
    hi = S;
  if (x > 0)
    while (hi - lo > 1n) {
      const mid = (lo + hi) / 2n;
      if (tail(mid) * alpha.q <= den * alpha.p) lo = mid;
      else hi = mid;
    }
  if (x > 0 && (tail(lo) * alpha.q > den * alpha.p || tail(hi) * alpha.q <= den * alpha.p))
    throw new Error('RM exact acceptance confidence bracket mismatch');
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
        x === 0
          ? null
          : serializeExactProbability(exactProbability(tail(lo), den, r.maxIntegerBits)),
      nextTail:
        x === 0
          ? null
          : serializeExactProbability(exactProbability(tail(hi), den, r.maxIntegerBits)),
      conditionalLogicalErrorUpper: upper,
      requiredWork,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
