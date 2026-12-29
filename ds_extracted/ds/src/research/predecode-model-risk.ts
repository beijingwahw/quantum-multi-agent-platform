/** A small exact logical-risk check for a full-DEM syndrome-verified candidate. */
import { composeDetectorModel } from './composed-detector-model.js';
import { evaluateExactLossSyndrome } from './exact-loss-syndrome.js';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
} from './exact-probability.js';
import {
  syndromeVerifiedPredecode,
  type SyndromePredecodeRequest,
} from './syndrome-verified-predecode.js';

export interface PredecodeModelRiskRequest {
  readonly predecode: SyndromePredecodeRequest;
  readonly maximumConditionalLogicalRisk: {
    readonly numerator: number | string;
    readonly denominator: number | string;
  };
  readonly maxStates: number;
  readonly maxWork: number;
}

/** Recompute the model and candidate instead of accepting a caller-provided
 * certificate. Compare aggregate logical-class probability, not candidate
 * fault-word likelihood. Bounds are under the declared independent model
 * only; no training accuracy or device calibration is being certified. */
export function assessPredecodeModelRisk(input: PredecodeModelRiskRequest) {
  const decision = syndromeVerifiedPredecode(input.predecode),
    model = composeDetectorModel(input.predecode.model),
    bits = input.predecode.model.maxRationalBits;
  const threshold = parseExactProbabilityFraction(
    input.maximumConditionalLogicalRisk.numerator,
    input.maximumConditionalLogicalRisk.denominator,
    bits,
  );
  const reference = evaluateExactLossSyndrome({
    contextId: model.contextId,
    sourceDemDigest: model.modelDigest,
    independenceModel: 'declared-independent-background-and-flags',
    detectorIds: model.declaredDetectors,
    logicalIds: model.declaredLogicalObservables,
    mechanisms: model.mechanisms.map((m, i) => ({
      id: 'canonical-mechanism-' + i,
      detectorIds: m.detectorIds,
      logicalIds: m.logicalIds,
      background: m.probability,
    })),
    flags: [],
    observedDetectors: decision.observedDetectors,
    maxStates: input.maxStates,
    maxWork: input.maxWork,
    maxRationalBits: bits,
  });
  const common = {
    decision,
    reference,
    maximumConditionalLogicalRisk: serializeExactProbability(threshold),
    empiricalLogicalErrorCertified: false as const,
  };
  if (reference.status !== 'conditioned')
    return {
      ...common,
      status:
        reference.status === 'budget-exceeded' ? 'defer-model-budget' : 'defer-impossible-syndrome',
      candidateConditionalRisk: null,
      excessRiskOverMAP: null,
    };
  if (!decision.fullSyndromeVerified || decision.candidateLogicalPrediction === null)
    return {
      ...common,
      status: 'defer-no-verified-candidate',
      candidateConditionalRisk: null,
      excessRiskOverMAP: null,
    };
  const active = new Set(decision.candidateLogicalPrediction),
    word = reference.logicalOrder.map((id) => (active.has(id) ? '1' : '0')).join(''),
    chosen = reference.logicalPosteriors!.find((r) => r.word === word);
  const probability =
    chosen === undefined
      ? { p: 0n, q: 1n }
      : {
          p: BigInt(chosen.probability.numerator),
          q: BigInt(chosen.probability.denominator),
        };
  const risk = exactProbability(probability.q - probability.p, probability.q, bits),
    best = reference.mapConditionalRisk!,
    optimal = { p: BigInt(best.numerator), q: BigInt(best.denominator) };
  // Difference can have a larger denominator than either operand. The oracle
  // used a common exact conditional mass denominator, so reduction remains
  // bounded by that denominator instead of treating budget exhaustion as zero.
  const excess = exactProbability(
    risk.p * optimal.q - optimal.p * risk.q,
    risk.q * optimal.q,
    bits,
  );
  return {
    ...common,
    candidateLogicalWord: word,
    status:
      risk.p * threshold.q <= threshold.p * risk.q
        ? 'commit-declared-model-risk'
        : 'defer-logical-risk',
    candidateConditionalRisk: serializeExactProbability(risk),
    excessRiskOverMAP: serializeExactProbability(excess),
  };
}
