import {
  certifyCategoricalMappingRobustPrediction,
  type CategoricalMappingRobustPredictionRequest,
} from '../../research/categorical-mapping-robust-prediction.js';
import { verifyCategoricalMappingRobustPrediction } from '../../research/categorical-mapping-robust-prediction-replay.js';
export interface CategoricalMappingPredictionArtifactRequest {
  readonly model: CategoricalMappingRobustPredictionRequest;
  readonly criterion: 'minimax-cost' | 'minimax-regret';
}
/** Select an original declared precompiled prediction alternative only from
 * the independently verified categorical regret/cost evidence. */
export function compileCategoricalMappingPredictionArtifact(
  input: CategoricalMappingPredictionArtifactRequest,
) {
  const r = structuredClone(input);
  if (!['minimax-cost', 'minimax-regret'].includes(r.criterion))
    throw new RangeError('Invalid categorical mapping prediction criterion');
  const proof = certifyCategoricalMappingRobustPrediction(r.model),
    replay = verifyCategoricalMappingRobustPrediction(r.model, proof);
  if (!replay.certificate)
    return {
      status: 'categorical-mapping-prediction-withheld' as const,
      proof,
      replay,
      artifact: null,
    };
  const c = replay.certificate,
    id = r.criterion === 'minimax-cost' ? c.minimaxCostId : c.minimaxRegretId;
  const alternative = r.model.alternatives.find((a) => a.id === id)!;
  return {
    status: 'verified-categorical-mapping-prediction-artifact' as const,
    proof,
    replay,
    artifact: {
      criterion: r.criterion,
      selectedAlternative: alternative,
      outcomeIds: r.model.outcomes.map((o) => o.id),
      denominator: c.denominator,
      objectiveNumerator:
        r.criterion === 'minimax-cost' ? c.worstCostNumerator : c.worstRegretNumerator,
      hardwareExecuted: false as const,
      scope: 'declared-precompiled-prediction-choice-not-measurement-or-device-execution' as const,
    },
  };
}
