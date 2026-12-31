import { createHash } from 'node:crypto';
import {
  composeNeutralAtomLayeredPrograms,
  type NeutralAtomLayeredProgramCompositionRequest,
} from '../../research/neutral-atom-layered-program-composition.js';
import { verifyNeutralAtomLayeredProgramComposition } from '../../research/neutral-atom-layered-program-composition-replay.js';
import type { NeutralAtomWorldlineRequest } from '../../research/neutral-atom-worldline-ledger.js';
import type { NeutralAtomFixedStageCompilerRequest } from '../../research/neutral-atom-fixed-stage-compiler.js';
import {
  compileNeutralAtomFixedStagePlanningArtifact,
  type NeutralAtomFixedStagePlanningArtifactRequest,
} from './neutral-atom-fixed-stage-planning-artifact.js';
import { verifyNeutralAtomFixedStagePlanningArtifact } from './neutral-atom-fixed-stage-planning-artifact-replay.js';
export interface NeutralAtomMultiprogramPlanningArtifactRequest {
  readonly composition: NeutralAtomLayeredProgramCompositionRequest;
  /** Original physical atom reserve is declared before this finite plan.
   * Extra unowned atoms are idle traps and remain in geometry checks. */
  readonly model: Omit<
    NeutralAtomWorldlineRequest,
    'steps' | 'stages' | 'requirePickupIntersectionClosure'
  >;
  readonly placements: NeutralAtomFixedStageCompilerRequest['placements'];
  readonly maxSearchWork: number;
  readonly resources: Omit<NeutralAtomFixedStagePlanningArtifactRequest, 'compiler'>;
}
/** Compose original job layers and ready times, enforce strict pickup
 * closure and fixed-placement physical replay, and report planned last
 * pulse completion only when the original resource admission succeeds. */
export function compileNeutralAtomMultiprogramPlanningArtifact(
  input: NeutralAtomMultiprogramPlanningArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-declared-layered-multiprogram-atom-worldline-planning' as const;
  const compositionProof = composeNeutralAtomLayeredPrograms(r.composition),
    compositionReplay = verifyNeutralAtomLayeredProgramComposition(r.composition, compositionProof);
  if (!compositionReplay.valid)
    return { status: 'multiprogram-composition-proof-withheld' as const, scope, certificate: null };
  const reserve = new Set(r.model.initial.map((a) => a.id));
  if (
    reserve.size !== r.model.initial.length ||
    r.composition.jobs.some((j) => j.atomIds.some((id) => !reserve.has(id)))
  )
    throw new RangeError('Original job atoms missing or duplicated in declared physical reserve');
  const request: NeutralAtomFixedStagePlanningArtifactRequest = {
    ...r.resources,
    compiler: {
      model: {
        ...r.model,
        stages: compositionProof.stages,
        requirePickupIntersectionClosure: true,
      },
      placements: r.placements,
      maxSearchWork: r.maxSearchWork,
      stageReadiness: compositionProof.stageReadiness,
    },
  };
  const fixedStageProof = compileNeutralAtomFixedStagePlanningArtifact(request),
    fixedStageReplay = verifyNeutralAtomFixedStagePlanningArtifact(request, fixedStageProof);
  if (!fixedStageReplay.certificate || !fixedStageProof.certificate)
    return { status: 'multiprogram-fixed-stage-proof-withheld' as const, scope, certificate: null };
  const selectedWorldline = fixedStageProof.certificate.selectedWorldline;
  const completion =
    selectedWorldline === null
      ? null
      : r.composition.jobs.map((j) => {
          const last = compositionProof.jobCompletion.find((x) => x.jobId === j.id)!;
          const pulse = selectedWorldline.steps.find(
            (s) => s.kind === 'pulse' && s.stageId === last.lastStageId,
          );
          if (!pulse || pulse.endTick < j.arrivalTick)
            throw new Error('Composed planned pulse completion invariant violated');
          return {
            jobId: j.id,
            arrivalTick: j.arrivalTick,
            lastNativePulseTick: pulse.endTick,
            turnaroundTicksToLastNativePulse: pulse.endTick - j.arrivalTick,
          };
        });
  const admitted = fixedStageReplay.certificate.admitted;
  const artifactDigest = createHash('sha256')
    .update(
      JSON.stringify([
        r,
        compositionProof,
        compositionReplay,
        fixedStageReplay.certificate,
        selectedWorldline,
        completion,
      ]),
    )
    .digest('hex');
  return {
    status: 'compiled-verified-multiprogram-atom-worldline-planning' as const,
    scope,
    certificate: {
      admitted,
      compositionProof,
      compositionReplay,
      fixedStageProof,
      fixedStageReplay,
      selectedWorldline,
      completion,
      artifactDigest,
      hardwareExecuted: false as const,
      globalRuntimeOptimumProved: false as const,
    },
  };
}
