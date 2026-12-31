import {
  certifyCategoricalShotConfidenceBox,
  type CategoricalShotConfidenceBoxRequest,
} from '../../research/categorical-shot-confidence-box.js';
import { verifyCategoricalShotConfidenceBox } from '../../research/categorical-shot-confidence-box-replay.js';
import {
  compileCategoricalMappingPredictionArtifact,
  type CategoricalMappingPredictionArtifactRequest,
} from './categorical-mapping-prediction-artifact.js';
export interface CategoricalShotMappingPredictionArtifactRequest {
  readonly confidence: CategoricalShotConfidenceBoxRequest;
  readonly maximumReplayTerms: number;
  readonly alternatives: CategoricalMappingPredictionArtifactRequest['model']['alternatives'];
  readonly criterion: CategoricalMappingPredictionArtifactRequest['criterion'];
}
/** Bind robust prediction to the exact supplied categorical shot confidence
 * box and independently verified precompiled route cost menu. */
export function compileCategoricalShotMappingPredictionArtifact(
  input: CategoricalShotMappingPredictionArtifactRequest,
) {
  const r = structuredClone(input);
  const confidence = certifyCategoricalShotConfidenceBox(r.confidence),
    replay = verifyCategoricalShotConfidenceBox(r.confidence, confidence, r.maximumReplayTerms);
  if (!replay.certificate)
    return {
      status: 'categorical-shot-mapping-prediction-withheld' as const,
      confidence,
      replay,
      prediction: null,
      artifact: null,
    };
  const box = replay.certificate.box,
    prediction = compileCategoricalMappingPredictionArtifact({
      model: { ...box, alternatives: r.alternatives },
      criterion: r.criterion,
    });
  if (!prediction.artifact)
    return {
      status: 'categorical-shot-mapping-prediction-withheld' as const,
      confidence,
      replay,
      prediction,
      artifact: null,
    };
  return {
    status: 'verified-categorical-shot-mapping-prediction-artifact' as const,
    confidence,
    replay,
    prediction,
    artifact: {
      modelDigest: replay.certificate.modelDigest,
      criterion: r.criterion,
      selectedAlternative: prediction.artifact.selectedAlternative,
      denominator: prediction.artifact.denominator,
      objectiveNumerator: prediction.artifact.objectiveNumerator,
      hardwareExecuted: false as const,
      scope: 'declared-IID-confidence-and-precompiled-route-choice-not-measured-advantage' as const,
    },
  };
}
