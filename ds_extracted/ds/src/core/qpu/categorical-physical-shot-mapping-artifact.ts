import {
  compileCategoricalMappingPhysicalCostTable,
  type CategoricalMappingPhysicalCostTableRequest,
} from '../../research/categorical-mapping-physical-cost-table.js';
import { verifyCategoricalMappingPhysicalCostTable } from '../../research/categorical-mapping-physical-cost-table-replay.js';
import {
  compileCategoricalShotMappingPredictionArtifact,
  type CategoricalShotMappingPredictionArtifactRequest,
} from './categorical-shot-mapping-prediction-artifact.js';
export interface CategoricalPhysicalShotMappingArtifactRequest {
  readonly physical: CategoricalMappingPhysicalCostTableRequest;
  readonly confidence: CategoricalShotMappingPredictionArtifactRequest['confidence'];
  readonly maximumReplayTerms: number;
  readonly criterion: CategoricalShotMappingPredictionArtifactRequest['criterion'];
}
/** Bind independently certified small physical graph repair costs to an
 * exact supplied categorical shot confidence box and robust plan selection. */
export function compileCategoricalPhysicalShotMappingArtifact(
  input: CategoricalPhysicalShotMappingArtifactRequest,
) {
  const r = structuredClone(input);
  if (
    JSON.stringify(r.physical.outcomes.map((x) => x.id)) !== JSON.stringify(r.confidence.outcomes)
  )
    throw new RangeError('Unmatched physical mapping outcomes and shot categories');
  const physical = compileCategoricalMappingPhysicalCostTable(r.physical),
    physicalReplay = verifyCategoricalMappingPhysicalCostTable(r.physical, physical);
  if (!physicalReplay.certificate?.rows.length)
    return {
      status: 'categorical-physical-shot-mapping-withheld' as const,
      physical,
      physicalReplay,
      prediction: null,
      artifact: null,
    };
  const alternatives = physicalReplay.certificate.rows.map((x) => ({
    id: x.id,
    actualOutcomeCosts: x.actualOutcomeCosts,
  }));
  const prediction = compileCategoricalShotMappingPredictionArtifact({
    confidence: r.confidence,
    maximumReplayTerms: r.maximumReplayTerms,
    criterion: r.criterion,
    alternatives,
  });
  if (!prediction.artifact)
    return {
      status: 'categorical-physical-shot-mapping-withheld' as const,
      physical,
      physicalReplay,
      prediction,
      artifact: null,
    };
  const id = prediction.artifact.selectedAlternative.id,
    selected = physicalReplay.certificate.rows.find((x) => x.id === id)!,
    layout = r.physical.predictions.find((x) => x.id === id)!.predictedLayout;
  return {
    status: 'verified-categorical-physical-shot-mapping-artifact' as const,
    physical,
    physicalReplay,
    prediction,
    artifact: {
      modelDigest: prediction.artifact.modelDigest,
      criterion: r.criterion,
      selectedPhysicalPredictionId: id,
      predictedLayout: layout,
      actualOutcomeCosts: selected.actualOutcomeCosts,
      repairs: selected.repairs,
      denominator: prediction.artifact.denominator,
      objectiveNumerator: prediction.artifact.objectiveNumerator,
      hardwareExecuted: false as const,
      scope: 'declared-graph-repairs-and-IID-confidence-plan-not-hardware-execution' as const,
    },
  };
}
