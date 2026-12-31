import type {
  CategoricalShotMappingPredictionArtifactRequest,
  compileCategoricalShotMappingPredictionArtifact,
} from './categorical-shot-mapping-prediction-artifact.js';
import { verifyCategoricalShotConfidenceBox } from '../../research/categorical-shot-confidence-box-replay.js';
import { verifyCategoricalMappingPredictionArtifact } from './categorical-mapping-prediction-artifact-replay.js';
export type CategoricalShotMappingPredictionArtifactReport = ReturnType<
  typeof compileCategoricalShotMappingPredictionArtifact
>;
export function verifyCategoricalShotMappingPredictionArtifact(
  input: CategoricalShotMappingPredictionArtifactRequest,
  claimed: CategoricalShotMappingPredictionArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    mismatch = (reason: string) => ({ status: 'proof-mismatch' as const, reason, artifact: null });
  if (!p.artifact) return { status: 'producer-withheld' as const, artifact: null };
  const v = verifyCategoricalShotConfidenceBox(r.confidence, p.confidence, r.maximumReplayTerms);
  if (
    !v.certificate ||
    JSON.stringify(v) !== JSON.stringify(p.replay) ||
    Object.is(p.prediction, null)
  )
    return mismatch('independent shot confidence source or box differs');
  const choice = verifyCategoricalMappingPredictionArtifact(
    { model: { ...v.certificate.box, alternatives: r.alternatives }, criterion: r.criterion },
    p.prediction,
  );
  if (!choice.artifact || Object.is(p.prediction.artifact, null))
    return mismatch('independent prediction choice differs');
  const a = p.artifact,
    b = p.prediction.artifact;
  if (
    !Object.is(p.status, 'verified-categorical-shot-mapping-prediction-artifact') ||
    !Object.is(a.hardwareExecuted, false) ||
    !Object.is(
      a.scope,
      'declared-IID-confidence-and-precompiled-route-choice-not-measured-advantage',
    ) ||
    a.modelDigest !== v.certificate.modelDigest ||
    a.criterion !== r.criterion ||
    a.denominator !== b.denominator ||
    a.objectiveNumerator !== b.objectiveNumerator ||
    JSON.stringify(a.selectedAlternative) !== JSON.stringify(b.selectedAlternative)
  )
    return mismatch('materialized confidence-bound prediction evidence differs');
  return {
    status: 'verified-categorical-shot-mapping-prediction-artifact-replay' as const,
    artifact: {
      modelDigest: v.certificate.modelDigest,
      selectedAlternativeId: choice.artifact.selectedAlternativeId,
      hardwareExecuted: false as const,
    },
  };
}
