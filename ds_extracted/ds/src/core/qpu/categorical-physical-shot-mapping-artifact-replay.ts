import type {
  CategoricalPhysicalShotMappingArtifactRequest,
  compileCategoricalPhysicalShotMappingArtifact,
} from './categorical-physical-shot-mapping-artifact.js';
import { verifyCategoricalMappingPhysicalCostTable } from '../../research/categorical-mapping-physical-cost-table-replay.js';
import { verifyCategoricalShotMappingPredictionArtifact } from './categorical-shot-mapping-prediction-artifact-replay.js';
export type CategoricalPhysicalShotMappingArtifactReport = ReturnType<
  typeof compileCategoricalPhysicalShotMappingArtifact
>;
export function verifyCategoricalPhysicalShotMappingArtifact(
  input: CategoricalPhysicalShotMappingArtifactRequest,
  claimed: CategoricalPhysicalShotMappingArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    mismatch = (reason: string) => ({ status: 'proof-mismatch' as const, reason, artifact: null });
  if (
    JSON.stringify(r.physical.outcomes.map((x) => x.id)) !== JSON.stringify(r.confidence.outcomes)
  )
    throw new RangeError('Unmatched physical mapping outcomes and shot categories');
  if (!p.artifact) return { status: 'producer-withheld' as const, artifact: null };
  const v = verifyCategoricalMappingPhysicalCostTable(r.physical, p.physical);
  if (
    !v.certificate?.rows.length ||
    JSON.stringify(v) !== JSON.stringify(p.physicalReplay) ||
    Object.is(p.prediction, null)
  )
    return mismatch('independent graph-backed prediction alternative population differs');
  const alternatives = v.certificate.rows.map((x) => ({
    id: x.id,
    actualOutcomeCosts: x.actualOutcomeCosts,
  }));
  const selected = verifyCategoricalShotMappingPredictionArtifact(
    {
      confidence: r.confidence,
      maximumReplayTerms: r.maximumReplayTerms,
      criterion: r.criterion,
      alternatives,
    },
    p.prediction,
  );
  if (!selected.artifact || Object.is(p.prediction.artifact, null))
    return mismatch(
      'independent categorical shot confidence or robust graph-backed choice differs',
    );
  const a = p.artifact,
    b = p.prediction.artifact,
    id = selected.artifact.selectedAlternativeId,
    expected = v.certificate.rows.find((x) => x.id === id),
    layout = r.physical.predictions.find((x) => x.id === id)?.predictedLayout;
  if (
    !expected ||
    !layout ||
    !Object.is(p.status, 'verified-categorical-physical-shot-mapping-artifact') ||
    !Object.is(a.scope, 'declared-graph-repairs-and-IID-confidence-plan-not-hardware-execution') ||
    !Object.is(a.hardwareExecuted, false) ||
    a.criterion !== r.criterion ||
    a.modelDigest !== selected.artifact.modelDigest ||
    a.selectedPhysicalPredictionId !== id ||
    JSON.stringify(a.predictedLayout) !== JSON.stringify(layout) ||
    JSON.stringify(a.repairs) !== JSON.stringify(expected.repairs) ||
    JSON.stringify(a.actualOutcomeCosts) !== JSON.stringify(expected.actualOutcomeCosts) ||
    a.denominator !== b.denominator ||
    a.objectiveNumerator !== b.objectiveNumerator
  )
    return mismatch('materialized selected physical prediction layout or repairs differ');
  return {
    status: 'verified-categorical-physical-shot-mapping-artifact-replay' as const,
    artifact: {
      modelDigest: a.modelDigest,
      selectedPhysicalPredictionId: id,
      hardwareExecuted: false as const,
    },
  };
}
