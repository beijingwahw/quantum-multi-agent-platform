import type {
  BoundedMultiMappingPlanningArtifactRequest,
  compileBoundedMultiMappingPlanningArtifact,
} from './bounded-multi-mapping-planning-artifact.js';
import {
  verifyBoundedMappingMerge,
  verifyBoundedLoopMappings,
} from '../../research/bounded-multi-mapping-replay.js';
export type BoundedMultiMappingPlanningArtifactReport = ReturnType<
  typeof compileBoundedMultiMappingPlanningArtifact
>;
export function verifyBoundedMultiMappingPlanningArtifact(
  input: BoundedMultiMappingPlanningArtifactRequest,
  claimed: BoundedMultiMappingPlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    mismatch = (reason: string) => ({ status: 'proof-mismatch' as const, reason, artifact: null });
  if (!p.artifact) return { status: 'producer-withheld' as const, artifact: null };
  const v =
    r.kind === 'merge'
      ? verifyBoundedMappingMerge(r.model, p.optimization, r.maximumReplayWork)
      : verifyBoundedLoopMappings(r.model, p.optimization, r.maximumReplayWork);
  if (
    v.status !== 'verified-optimal-bounded-mapping' ||
    JSON.stringify(v) !== JSON.stringify(p.replay)
  )
    return mismatch('independent bounded mapping optimum or physical repairs differ');
  const a = p.artifact,
    c = v.certificate;
  const expected = c.representativeIds.map((id) => ({
    id,
    layout: r.model.candidates.find((x) => x.id === id)!.layout,
  }));
  if (
    !Object.is(p.status, 'verified-bounded-multi-mapping-planning-artifact') ||
    !Object.is(a.hardwareExecuted, false) ||
    !Object.is(a.scope, 'declared-finite-dynamic-mapping-repair-not-hardware-execution') ||
    a.kind !== r.kind ||
    JSON.stringify(a.representatives) !== JSON.stringify(expected) ||
    JSON.stringify(a.repairs) !== JSON.stringify(p.optimization.repairs) ||
    JSON.stringify(a.backedges) !== JSON.stringify(p.optimization.backedges) ||
    a.weightedCost !== c.weightedCost
  )
    return mismatch('compiled mapping layouts or physical swap plan differs');
  return {
    status: 'verified-bounded-multi-mapping-planning-artifact-replay' as const,
    artifact: {
      kind: r.kind,
      representatives: expected.length,
      weightedCost: c.weightedCost,
      hardwareExecuted: false as const,
    },
  };
}
