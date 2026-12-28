/** Evidence-bound small-instance MAP loss decoder crosscheck, not empirical logical failure. */
import {
  evaluateExactLossSyndrome,
  type ExactLossSyndromeRequest,
  type ExactLossSyndromeReport,
} from './exact-loss-syndrome.js';
import {
  exactProbability,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
import type { ExactProbabilityRecord } from './joint-erasure-pauli-channel.js';
export interface LossDecoderPrediction {
  readonly executionId: string;
  readonly contextId: string;
  readonly modelDigest: string;
  readonly observedDetectors: readonly string[];
  readonly logicalOrder: readonly string[];
  readonly logicalWord: string;
}
export interface LossDecoderDecisionReport {
  readonly status: 'map-optimal' | 'suboptimal' | 'impossible-syndrome' | 'budget-exceeded';
  readonly prediction: LossDecoderPrediction;
  readonly reference: ExactLossSyndromeReport;
  readonly conditionalDecisionRisk: ExactProbabilityRecord | null;
  readonly excessConditionalRisk: ExactProbabilityRecord | null;
}
/** Recompute the exact syndrome reference instead of accepting a caller's
 * asserted optimum. Require the same model, observation and bit labeling.
 * Compare conditional loss under the declared model, not a physical trial. */
export function evaluateLossDecoderDecision(
  request: ExactLossSyndromeRequest,
  prediction: LossDecoderPrediction,
): LossDecoderDecisionReport {
  const reference = evaluateExactLossSyndrome(request);
  if (
    typeof prediction.executionId !== 'string' ||
    !prediction.executionId.trim() ||
    prediction.contextId !== reference.contextId ||
    prediction.modelDigest !== reference.modelDigest ||
    prediction.logicalOrder.length !== reference.logicalOrder.length ||
    Array.from(prediction.logicalOrder).some((id, i) => id !== reference.logicalOrder[i]) ||
    prediction.observedDetectors.length !== reference.observedDetectors.length ||
    [...prediction.observedDetectors]
      .sort()
      .some((id, i) => id !== reference.observedDetectors[i]) ||
    typeof prediction.logicalWord !== 'string' ||
    prediction.logicalWord.length !== reference.logicalOrder.length ||
    /[^01]/.test(prediction.logicalWord)
  )
    throw new RangeError('Decoder prediction model, syndrome or logical labeling mismatch');
  const common = { prediction, reference };
  if (reference.status !== 'conditioned')
    return {
      ...common,
      status: reference.status,
      conditionalDecisionRisk: null,
      excessConditionalRisk: null,
    };
  const parse = (p: ExactProbabilityRecord): ExactProbability => ({
    p: BigInt(p.numerator),
    q: BigInt(p.denominator),
  });
  const bits = request.maxRationalBits;
  const chosen = reference.logicalPosteriors!.find((p) => p.word === prediction.logicalWord);
  const probability = chosen ? parse(chosen.probability) : { p: 0n, q: 1n };
  const risk = exactProbability(probability.q - probability.p, probability.q, bits),
    optimal = parse(reference.mapConditionalRisk!);
  const excess = exactProbability(
    risk.p * optimal.q - optimal.p * risk.q,
    risk.q * optimal.q,
    bits,
  );
  const status = excess.p === 0n ? 'map-optimal' : 'suboptimal';
  return {
    ...common,
    status,
    conditionalDecisionRisk: serializeExactProbability(risk),
    excessConditionalRisk: serializeExactProbability(excess),
  };
}
