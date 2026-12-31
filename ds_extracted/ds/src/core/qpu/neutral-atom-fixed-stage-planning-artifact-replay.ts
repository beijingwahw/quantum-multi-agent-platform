import { createHash } from 'node:crypto';
import { verifyNeutralAtomFixedStageCompilation } from '../../research/neutral-atom-fixed-stage-compiler-replay.js';
import type {
  NeutralAtomFixedStagePlanningArtifactRequest,
  compileNeutralAtomFixedStagePlanningArtifact,
} from './neutral-atom-fixed-stage-planning-artifact.js';
export type NeutralAtomFixedStagePlanningArtifactReport = ReturnType<
  typeof compileNeutralAtomFixedStagePlanningArtifact
>;
export function verifyNeutralAtomFixedStagePlanningArtifact(
  input: NeutralAtomFixedStagePlanningArtifactRequest,
  claimed: NeutralAtomFixedStagePlanningArtifactReport,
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
  if (
    !Number.isSafeInteger(r.maximumExecutionTicks) ||
    r.maximumExecutionTicks < 0 ||
    typeof r.maximumLogLossUnits !== 'string' ||
    !/^(0|[1-9][0-9]{0,127})$/.test(r.maximumLogLossUnits) ||
    !Number.isSafeInteger(r.maxIndependentWork) ||
    r.maxIndependentWork < 1 ||
    r.maxIndependentWork > 20000000
  )
    return mismatch('Invalid original resource caps');
  const replay = verifyNeutralAtomFixedStageCompilation(
    { ...r.compiler, includeSegmentEvidence: true },
    c.proof,
    r.maxIndependentWork,
  );
  if (!replay.valid) return mismatch(replay.error ?? 'Fixed-stage proof withheld');
  const metrics = {
    minimumTicks: c.proof.minimumTicks,
    logLossUnits: c.proof.proof?.totalLogLossUnits ?? null,
    transfers: c.proof.proof?.transfers ?? null,
  };
  const rejections =
    metrics.minimumTicks === null || metrics.logLossUnits === null
      ? ['fixed-placement-direct-transport-infeasible']
      : [
          ...(BigInt(metrics.minimumTicks) > BigInt(r.maximumExecutionTicks)
            ? ['execution-tick-cap']
            : []),
          ...(BigInt(metrics.logLossUnits) > BigInt(r.maximumLogLossUnits)
            ? ['declared-log-loss-cap']
            : []),
        ];
  const admitted = rejections.length === 0,
    selectedWorldline = admitted ? c.proof.worldline : null;
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, c.proof, replay, metrics, rejections, selectedWorldline]))
    .digest('hex');
  if (
    !Object.is(p.scope, 'verified-fixed-placement-direct-atom-worldline-planning') ||
    !Object.is(p.status, 'compiled-verified-fixed-stage-planning') ||
    JSON.stringify([
      c.admitted,
      c.replay,
      c.metrics,
      c.rejections,
      c.selectedWorldline,
      c.artifactDigest,
      c.hardwareExecuted,
      c.globalPlacementOptimumProved,
    ]) !==
      JSON.stringify([
        admitted,
        replay,
        metrics,
        rejections,
        selectedWorldline,
        artifactDigest,
        false,
        false,
      ])
  )
    return mismatch('Fixed-stage planning admission, scope or source binding mismatch');
  return {
    status: 'verified-fixed-stage-planning' as const,
    certificate: {
      admitted,
      metrics,
      rejections,
      artifactDigest,
      hardwareExecuted: false as const,
    },
  };
}
