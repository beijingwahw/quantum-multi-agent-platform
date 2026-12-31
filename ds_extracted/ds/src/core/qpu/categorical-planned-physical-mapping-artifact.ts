import {
  compileCategoricalShotBudgetDesignArtifact,
  type CategoricalShotBudgetDesignArtifactRequest,
} from './categorical-shot-budget-design-artifact.js';
import {
  compileCategoricalPhysicalShotMappingArtifact,
  type CategoricalPhysicalShotMappingArtifactRequest,
} from './categorical-physical-shot-mapping-artifact.js';
export interface CategoricalPlannedPhysicalMappingArtifactRequest {
  readonly planned: CategoricalShotBudgetDesignArtifactRequest;
  readonly observed: CategoricalPhysicalShotMappingArtifactRequest;
}
function sameDesign(r: CategoricalPlannedPhysicalMappingArtifactRequest) {
  const d = r.planned.design,
    c = r.observed.confidence;
  return (
    d.outcomeCount === c.outcomes.length &&
    d.gridBits === c.gridBits &&
    JSON.stringify(d.alphaPerEndpoint) === JSON.stringify(c.alphaPerEndpoint) &&
    JSON.stringify(d.maximumFamilyAlpha) === JSON.stringify(c.maximumFamilyAlpha)
  );
}
/** Bind an independently verified prospective width plan to the actual
 * supplied shot population and graph-backed robust mapping choice. */
export function compileCategoricalPlannedPhysicalMappingArtifact(
  input: CategoricalPlannedPhysicalMappingArtifactRequest,
) {
  const r = structuredClone(input),
    plan = compileCategoricalShotBudgetDesignArtifact(r.planned);
  if (
    !plan.artifact ||
    !sameDesign(r) ||
    r.observed.confidence.shots.length !== plan.artifact.plannedShots
  )
    return {
      status: 'categorical-planned-physical-mapping-withheld' as const,
      plan,
      observed: null,
      artifact: null,
    };
  const observed = compileCategoricalPhysicalShotMappingArtifact(r.observed);
  if (!observed.artifact)
    return {
      status: 'categorical-planned-physical-mapping-withheld' as const,
      plan,
      observed,
      artifact: null,
    };
  const box = observed.prediction.replay.certificate.box;
  if (
    box.outcomes.some((x) => x.upperNumerator - x.lowerNumerator > plan.artifact.targetWidthUnits)
  )
    return {
      status: 'categorical-planned-physical-mapping-withheld' as const,
      plan,
      observed,
      artifact: null,
    };
  return {
    status: 'verified-categorical-planned-physical-mapping-artifact' as const,
    plan,
    observed,
    artifact: {
      plannedShots: plan.artifact.plannedShots,
      modelDigest: observed.artifact.modelDigest,
      selectedPhysicalPredictionId: observed.artifact.selectedPhysicalPredictionId,
      targetWidthUnits: plan.artifact.targetWidthUnits,
      hardwareExecuted: false as const,
      scope:
        'prospective-plan-bound-to-supplied-shot-evidence-and-physical-repair-not-device-execution' as const,
    },
  };
}
