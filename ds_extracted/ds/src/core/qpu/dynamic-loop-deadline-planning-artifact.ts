import { createHash } from 'node:crypto';
import {
  optimizeDynamicLoopDeadlineRobustPolicy,
  type DynamicLoopDeadlineRobustPolicyRequest,
} from '../../research/dynamic-loop-deadline-robust-policy.js';
import { verifyDynamicLoopDeadlineRobustPolicy } from '../../research/dynamic-loop-deadline-robust-policy-replay.js';
/** Core planning admission for one shared stationary mapping repair
 * policy under a complete declared scenario menu. Meet the joint finite
 * iteration/SWAP target in every scenario or expose the exact menu upper
 * bound if the target cannot be met. No actual compiler/hardware action. */
export function compileDynamicLoopDeadlinePlanningArtifact(
  input: DynamicLoopDeadlineRobustPolicyRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-finite-scenario-dynamic-loop-deadline-planning-artifact' as const,
    p = optimizeDynamicLoopDeadlineRobustPolicy(r),
    v = verifyDynamicLoopDeadlineRobustPolicy(r, p);
  if (!v.certificate)
    return {
      status: 'dynamic-loop-core-deadline-proof-withheld' as const,
      scope,
      certificate: null,
    };
  let at = 0;
  const choices = r.base.representatives.flatMap((rep) =>
    rep.outcomes.map((outcome) => {
      const a = outcome.alternatives[v.certificate.selectedAlternativeIndices[at++]!]!;
      return {
        representativeId: rep.id,
        outcomeId: outcome.id,
        alternativeId: a.id,
        nextRepresentativeId: a.nextRepresentativeId,
        repair: a.repair,
      };
    }),
  );
  const digest = createHash('sha256')
    .update(JSON.stringify([r, v.certificate, choices]))
    .digest('hex');
  return {
    status: v.certificate.minimumSuccessEstablishedInEveryDeclaredScenario
      ? ('compiled-verified-dynamic-loop-deadline-plan' as const)
      : ('certified-dynamic-loop-declared-policy-menu-target-unmet' as const),
    scope,
    certificate: {
      artifactDigest: digest,
      robustPolicyProof: p,
      independentRobustPolicyReplay: v,
      choices,
      worstDeclaredScenarioJointSuccess: v.certificate.maximumWorstScenarioSuccess,
      minimumSuccessEstablishedInEveryDeclaredScenario:
        v.certificate.minimumSuccessEstablishedInEveryDeclaredScenario,
      continuousUncertaintyGuaranteeEstablished: false as const,
      actualCompilerExecutionEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
