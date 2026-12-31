import {
  optimizeBoundedMappingMerge,
  optimizeBoundedLoopMappings,
  type BoundedMappingRequest,
  type BoundedLoopMappingRequest,
} from '../../research/bounded-multi-mapping.js';
import {
  verifyBoundedMappingMerge,
  verifyBoundedLoopMappings,
} from '../../research/bounded-multi-mapping-replay.js';
export type BoundedMultiMappingPlanningArtifactRequest =
  | {
      readonly kind: 'merge';
      readonly model: BoundedMappingRequest;
      readonly maximumReplayWork: number;
    }
  | {
      readonly kind: 'loop';
      readonly model: BoundedLoopMappingRequest;
      readonly maximumReplayWork: number;
    };
/** Materialize bounded dynamic branch/loop representative layouts and
 * concrete physical repair swaps after complete independent replay. */
export function compileBoundedMultiMappingPlanningArtifact(
  input: BoundedMultiMappingPlanningArtifactRequest,
) {
  const r = structuredClone(input);
  const optimization =
    r.kind === 'merge'
      ? optimizeBoundedMappingMerge(r.model)
      : optimizeBoundedLoopMappings(r.model);
  const replay =
    r.kind === 'merge'
      ? verifyBoundedMappingMerge(r.model, optimization, r.maximumReplayWork)
      : verifyBoundedLoopMappings(r.model, optimization, r.maximumReplayWork);
  if (
    optimization.status !== 'optimal-in-declared-candidates' ||
    replay.status !== 'verified-optimal-bounded-mapping'
  )
    return {
      status: 'bounded-multi-mapping-plan-withheld' as const,
      optimization,
      replay,
      artifact: null,
    };
  const representatives = optimization.representativeIds.map((id) => {
    const c = r.model.candidates.find((x) => x.id === id)!;
    return { id, layout: c.layout };
  });
  return {
    status: 'verified-bounded-multi-mapping-planning-artifact' as const,
    optimization,
    replay,
    artifact: {
      kind: r.kind,
      representatives,
      repairs: optimization.repairs,
      backedges: optimization.backedges,
      weightedCost: replay.certificate.weightedCost,
      hardwareExecuted: false as const,
      scope: 'declared-finite-dynamic-mapping-repair-not-hardware-execution' as const,
    },
  };
}
