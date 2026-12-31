import { certifyExactCategoricalSectorMap } from './exact-categorical-sector-map.js';
import { freezeMultiSectorDecoderAudit } from './multi-sector-decoder-audit.js';
import {
  simulateMultiSectorDecoderAudit,
  type SimulatedMultiSectorDecoderAuditRequest,
} from './simulated-multi-sector-decoder-audit.js';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';

export interface CategoricalDecoderAuditReferenceRequest {
  readonly simulation: SimulatedMultiSectorDecoderAuditRequest;
  readonly maxReferenceStates: number;
  readonly maxReferenceTransitions: number;
}
/** Exact finite-model reference beneath a frozen audit. A single stochastic
 * confidence miss is reported rather than treated as an impossible event. */
export function evaluateCategoricalDecoderAuditReference(
  r: CategoricalDecoderAuditReferenceRequest,
) {
  const s = structuredClone(r.simulation);
  const reference = certifyExactCategoricalSectorMap({
    model: s.model,
    predictions: s.plans.map((p) => ({ syndrome: p.syndrome, sector: p.prediction })),
    maxStates: r.maxReferenceStates,
    maxTransitions: r.maxReferenceTransitions,
  });
  const scope =
    'independent-exact-finite-model-reference-to-simulation-confidence-not-hardware-validation' as const;
  if (reference.certificate === null)
    return { status: 'exact-reference-withheld' as const, scope, evidence: null };
  const model = reference.certificate;
  const marker = freezeMultiSectorDecoderAudit(s.model, s.plans, s.maxConfigurations);
  const discrete = marker.discreteTicketMass(s.ticketBits);
  const sim = simulateMultiSectorDecoderAudit(s);
  if (sim.evidence === null)
    return { status: 'simulation-withheld' as const, scope, evidence: null };
  const shot = sim.evidence;
  if (model.modelDigest !== shot.modelDigest || marker.planDigest !== shot.planDigest)
    throw new Error('Reference and audit model identity mismatch');
  const bits = Math.max(s.model.maxRationalBits, s.confidence.maxIntegerBits);
  const parse = (x: { numerator: string; denominator: string }) =>
    parseExactProbabilityFraction(x.numerator, x.denominator, bits);
  const cmp = (a: ExactProbability, b: ExactProbability) => a.p * b.q - b.p * a.q;
  const lower = parse(discrete.discreteMarkedMass),
    continuous = parse(discrete.idealContinuousMarkedMass);
  const found = parse(marker.foundUnionMapLossLowerBound),
    optimal = parse(model.exactOptimalLogicalFailure),
    decoder = parse(model.exactDecoderLogicalFailure);
  if (
    cmp(lower, continuous) > 0n ||
    cmp(continuous, found) > 0n ||
    cmp(found, optimal) > 0n ||
    cmp(optimal, decoder) > 0n
  )
    throw new Error('Frozen audit violates exact categorical reference bound chain');
  const excess = parse(model.exactAvoidableLogicalFailure);
  const headroom =
    decoder.p === 0n ? null : exactProbability(excess.p * decoder.q, excess.q * decoder.p, bits);
  const confidence = shot.confidence.certificate;
  return {
    status: 'reference-compared' as const,
    scope,
    evidence: {
      planDigest: marker.planDigest,
      modelDigest: marker.modelDigest,
      discreteTicketMass: discrete,
      exactReference: model,
      simulation: shot,
      exactHeadroom: headroom === null ? null : serializeExactProbability(headroom),
      confidenceSampleCoverage:
        confidence === null
          ? null
          : {
              optimalIntervalContainsExactModel:
                cmp(parse(confidence.optimalLogicalErrorInterval.lower), optimal) <= 0n &&
                cmp(optimal, parse(confidence.optimalLogicalErrorInterval.upper)) <= 0n,
              decoderUpperContainsExactModel:
                cmp(decoder, parse(confidence.decoderLogicalErrorUpper)) <= 0n,
              headroomUpperContainsExactModel:
                headroom === null ? null : cmp(headroom, parse(confidence.headroomUpper)) <= 0n,
              classification:
                'one-simulated-sample-coverage-observation-not-proof-of-universal-coverage' as const,
            },
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
