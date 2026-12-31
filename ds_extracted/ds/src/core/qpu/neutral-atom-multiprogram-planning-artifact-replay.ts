import { createHash } from 'node:crypto';
import { verifyNeutralAtomLayeredProgramComposition } from '../../research/neutral-atom-layered-program-composition-replay.js';
import { verifyNeutralAtomFixedStagePlanningArtifact } from './neutral-atom-fixed-stage-planning-artifact-replay.js';
import type { NeutralAtomFixedStagePlanningArtifactRequest } from './neutral-atom-fixed-stage-planning-artifact.js';
import type {
  NeutralAtomMultiprogramPlanningArtifactRequest,
  compileNeutralAtomMultiprogramPlanningArtifact,
} from './neutral-atom-multiprogram-planning-artifact.js';
export type NeutralAtomMultiprogramPlanningArtifactReport = ReturnType<
  typeof compileNeutralAtomMultiprogramPlanningArtifact
>;
export function verifyNeutralAtomMultiprogramPlanningArtifact(
  input: NeutralAtomMultiprogramPlanningArtifactRequest,
  claimed: NeutralAtomMultiprogramPlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  const compositionReplay = verifyNeutralAtomLayeredProgramComposition(
    r.composition,
    c.compositionProof,
  );
  if (!compositionReplay.valid)
    return mismatch(compositionReplay.error ?? 'Composed native layer replay withheld');
  const reserve = r.model.initial.map((a) => a.id);
  if (
    new Set(reserve).size !== reserve.length ||
    r.composition.jobs.some((j) => j.atomIds.some((id) => !reserve.includes(id)))
  )
    return mismatch('Original job atom reserve binding differs');
  const request: NeutralAtomFixedStagePlanningArtifactRequest = {
    ...r.resources,
    compiler: {
      model: {
        ...r.model,
        stages: c.compositionProof.stages,
        requirePickupIntersectionClosure: true,
      },
      placements: r.placements,
      maxSearchWork: r.maxSearchWork,
      stageReadiness: c.compositionProof.stageReadiness,
    },
  };
  const fixedStageReplay = verifyNeutralAtomFixedStagePlanningArtifact(request, c.fixedStageProof);
  if (!fixedStageReplay.certificate || Object.is(c.fixedStageProof.certificate, null))
    return mismatch('Composed fixed stage physical replay withheld');
  const selectedWorldline = c.fixedStageProof.certificate.selectedWorldline;
  let completion: null | Array<{
    jobId: string;
    arrivalTick: number;
    lastNativePulseTick: number;
    turnaroundTicksToLastNativePulse: number;
  }> = null;
  if (selectedWorldline) {
    const ends = new Map(
      selectedWorldline.steps.flatMap((s) =>
        s.kind === 'pulse' ? [[s.stageId, s.endTick] as const] : [],
      ),
    );
    completion = [];
    for (const j of r.composition.jobs) {
      const finalLayer = j.layers[j.layers.length - 1]!;
      const stage = r.composition.composition.find((s) =>
        s.layers.some((ref) => ref.jobId === j.id && ref.layerId === finalLayer.id),
      );
      const end = stage ? ends.get(stage.stageId) : undefined;
      if (end === undefined || end < j.arrivalTick)
        return mismatch('Original last job layer completion missing');
      completion.push({
        jobId: j.id,
        arrivalTick: j.arrivalTick,
        lastNativePulseTick: end,
        turnaroundTicksToLastNativePulse: end - j.arrivalTick,
      });
    }
  }
  const admitted = fixedStageReplay.certificate.admitted;
  const artifactDigest = createHash('sha256')
    .update(
      JSON.stringify([
        r,
        c.compositionProof,
        compositionReplay,
        fixedStageReplay.certificate,
        selectedWorldline,
        completion,
      ]),
    )
    .digest('hex');
  if (
    !Object.is(p.status, 'compiled-verified-multiprogram-atom-worldline-planning') ||
    !Object.is(p.scope, 'verified-declared-layered-multiprogram-atom-worldline-planning') ||
    JSON.stringify([
      c.admitted,
      c.compositionReplay,
      c.fixedStageReplay,
      c.selectedWorldline,
      c.completion,
      c.artifactDigest,
      c.hardwareExecuted,
      c.globalRuntimeOptimumProved,
    ]) !==
      JSON.stringify([
        admitted,
        compositionReplay,
        fixedStageReplay,
        selectedWorldline,
        completion,
        artifactDigest,
        false,
        false,
      ])
  )
    return mismatch('Composed physical plan, original job completion or digest differs');
  return {
    status: 'verified-multiprogram-atom-worldline-planning' as const,
    certificate: {
      admitted,
      completion,
      metrics: fixedStageReplay.certificate.metrics,
      artifactDigest,
      hardwareExecuted: false as const,
    },
  };
}
