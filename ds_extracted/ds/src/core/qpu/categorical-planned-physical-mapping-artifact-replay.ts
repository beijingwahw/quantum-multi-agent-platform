import type {
  CategoricalPlannedPhysicalMappingArtifactRequest,
  compileCategoricalPlannedPhysicalMappingArtifact,
} from './categorical-planned-physical-mapping-artifact.js';
import { verifyCategoricalShotBudgetDesignArtifact } from './categorical-shot-budget-design-artifact-replay.js';
import { verifyCategoricalPhysicalShotMappingArtifact } from './categorical-physical-shot-mapping-artifact-replay.js';
export type CategoricalPlannedPhysicalMappingArtifactReport = ReturnType<
  typeof compileCategoricalPlannedPhysicalMappingArtifact
>;
export function verifyCategoricalPlannedPhysicalMappingArtifact(
  input: CategoricalPlannedPhysicalMappingArtifactRequest,
  claimed: CategoricalPlannedPhysicalMappingArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    mismatch = (reason: string) => ({ status: 'proof-mismatch' as const, reason, artifact: null });
  if (!p.artifact) return { status: 'producer-withheld' as const, artifact: null };
  const plan = verifyCategoricalShotBudgetDesignArtifact(r.planned, p.plan);
  if (!plan.artifact || Object.is(p.observed, null))
    return mismatch('independent prospective shot plan absent');
  const d = r.planned.design,
    c = r.observed.confidence;
  if (
    d.outcomeCount !== c.outcomes.length ||
    d.gridBits !== c.gridBits ||
    JSON.stringify(d.alphaPerEndpoint) !== JSON.stringify(c.alphaPerEndpoint) ||
    JSON.stringify(d.maximumFamilyAlpha) !== JSON.stringify(c.maximumFamilyAlpha) ||
    c.shots.length !== plan.artifact.plannedShots
  )
    return mismatch('actual supplied shots or confidence model differs from prospective plan');
  const v = verifyCategoricalPhysicalShotMappingArtifact(r.observed, p.observed);
  if (!v.artifact || Object.is(p.observed.prediction, null))
    return mismatch('independent graph-backed observed prediction differs');
  const box = p.observed.prediction.replay.certificate.box;
  if (box.outcomes.some((x) => x.upperNumerator - x.lowerNumerator > d.targetWidthUnits))
    return mismatch('actual observed width exceeds original prospective target');
  const a = p.artifact;
  if (
    !Object.is(p.status, 'verified-categorical-planned-physical-mapping-artifact') ||
    !Object.is(a.hardwareExecuted, false) ||
    !Object.is(
      a.scope,
      'prospective-plan-bound-to-supplied-shot-evidence-and-physical-repair-not-device-execution',
    ) ||
    a.plannedShots !== plan.artifact.plannedShots ||
    a.targetWidthUnits !== d.targetWidthUnits ||
    a.modelDigest !== v.artifact.modelDigest ||
    a.selectedPhysicalPredictionId !== v.artifact.selectedPhysicalPredictionId
  )
    return mismatch('materialized plan/actual prediction linkage differs');
  return {
    status: 'verified-categorical-planned-physical-mapping-artifact-replay' as const,
    artifact: {
      plannedShots: a.plannedShots,
      modelDigest: a.modelDigest,
      selectedPhysicalPredictionId: a.selectedPhysicalPredictionId,
      hardwareExecuted: false as const,
    },
  };
}
