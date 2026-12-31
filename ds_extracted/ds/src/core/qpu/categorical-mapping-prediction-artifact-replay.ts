import type {
  CategoricalMappingPredictionArtifactRequest,
  compileCategoricalMappingPredictionArtifact,
} from './categorical-mapping-prediction-artifact.js';
import { verifyCategoricalMappingRobustPrediction } from '../../research/categorical-mapping-robust-prediction-replay.js';
export type CategoricalMappingPredictionArtifactReport = ReturnType<
  typeof compileCategoricalMappingPredictionArtifact
>;
export function verifyCategoricalMappingPredictionArtifact(
  input: CategoricalMappingPredictionArtifactRequest,
  claimed: CategoricalMappingPredictionArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    mismatch = (reason: string) => ({ status: 'proof-mismatch' as const, reason, artifact: null });
  if (!['minimax-cost', 'minimax-regret'].includes(r.criterion))
    throw new RangeError('Invalid categorical mapping replay criterion');
  if (!p.artifact) return { status: 'producer-withheld' as const, artifact: null };
  const v = verifyCategoricalMappingRobustPrediction(r.model, p.proof);
  if (!v.certificate || JSON.stringify(v) !== JSON.stringify(p.replay))
    return mismatch('independent categorical prediction proof differs');
  const c = v.certificate,
    a = p.artifact,
    id = r.criterion === 'minimax-cost' ? c.minimaxCostId : c.minimaxRegretId;
  const chosen = r.model.alternatives.find((x) => x.id === id)!;
  if (
    !Object.is(p.status, 'verified-categorical-mapping-prediction-artifact') ||
    !Object.is(a.hardwareExecuted, false) ||
    !Object.is(
      a.scope,
      'declared-precompiled-prediction-choice-not-measurement-or-device-execution',
    ) ||
    a.criterion !== r.criterion ||
    a.denominator !== c.denominator ||
    a.objectiveNumerator !==
      (r.criterion === 'minimax-cost' ? c.worstCostNumerator : c.worstRegretNumerator) ||
    JSON.stringify(a.selectedAlternative) !== JSON.stringify(chosen) ||
    JSON.stringify(a.outcomeIds) !== JSON.stringify(r.model.outcomes.map((x) => x.id))
  )
    return mismatch('materialized original prediction alternative or criterion differs');
  return {
    status: 'verified-categorical-mapping-prediction-artifact-replay' as const,
    artifact: { selectedAlternativeId: id, hardwareExecuted: false as const },
  };
}
