import { createHash } from 'node:crypto';
import {
  compileNeutralAtomFixedStages,
  type NeutralAtomFixedStageCompilerRequest,
} from '../../research/neutral-atom-fixed-stage-compiler.js';
import { verifyNeutralAtomFixedStageCompilation } from '../../research/neutral-atom-fixed-stage-compiler-replay.js';
export interface NeutralAtomFixedStagePlanningArtifactRequest {
  readonly compiler: Omit<NeutralAtomFixedStageCompilerRequest, 'includeSegmentEvidence'>;
  readonly maxIndependentWork: number;
  readonly maximumExecutionTicks: number;
  /** Canonical nonnegative integer in original model cost units. */
  readonly maximumLogLossUnits: string;
}
/** Compile verified fixed placement/direct movement only. Both the native
 * geometry and exact segment time optimum must independently replay. */
export function compileNeutralAtomFixedStagePlanningArtifact(
  input: NeutralAtomFixedStagePlanningArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-fixed-placement-direct-atom-worldline-planning' as const;
  if (
    !Number.isSafeInteger(r.maximumExecutionTicks) ||
    r.maximumExecutionTicks < 0 ||
    typeof r.maximumLogLossUnits !== 'string' ||
    !/^(0|[1-9][0-9]{0,127})$/.test(r.maximumLogLossUnits) ||
    !Number.isSafeInteger(r.maxIndependentWork) ||
    r.maxIndependentWork < 1 ||
    r.maxIndependentWork > 20000000
  )
    throw new RangeError('Invalid fixed-stage planning resource caps');
  const request = { ...r.compiler, includeSegmentEvidence: true },
    proof = compileNeutralAtomFixedStages(request),
    replay = verifyNeutralAtomFixedStageCompilation(request, proof, r.maxIndependentWork);
  if (!replay.valid)
    return { status: 'fixed-stage-independent-proof-withheld' as const, scope, certificate: null };
  const metrics = {
    minimumTicks: proof.minimumTicks,
    logLossUnits: proof.proof?.totalLogLossUnits ?? null,
    transfers: proof.proof?.transfers ?? null,
  };
  const rejections = [];
  if (proof.minimumTicks === null || Object.is(proof.proof, null))
    rejections.push('fixed-placement-direct-transport-infeasible');
  else {
    if (BigInt(proof.minimumTicks) > BigInt(r.maximumExecutionTicks))
      rejections.push('execution-tick-cap');
    if (BigInt(proof.proof.totalLogLossUnits) > BigInt(r.maximumLogLossUnits))
      rejections.push('declared-log-loss-cap');
  }
  const admitted = rejections.length === 0,
    selectedWorldline = admitted ? proof.worldline : null;
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, proof, replay, metrics, rejections, selectedWorldline]))
    .digest('hex');
  return {
    status: 'compiled-verified-fixed-stage-planning' as const,
    scope,
    certificate: {
      admitted,
      proof,
      replay,
      metrics,
      rejections,
      selectedWorldline,
      artifactDigest,
      hardwareExecuted: false as const,
      globalPlacementOptimumProved: false as const,
    },
  };
}
