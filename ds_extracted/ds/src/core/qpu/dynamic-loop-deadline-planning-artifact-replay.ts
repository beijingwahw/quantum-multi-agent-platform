import { createHash } from 'node:crypto';
import { verifyDynamicLoopDeadlineRobustPolicy } from '../../research/dynamic-loop-deadline-robust-policy-replay.js';
import type { DynamicLoopDeadlineRobustPolicyRequest } from '../../research/dynamic-loop-deadline-robust-policy.js';
import type { compileDynamicLoopDeadlinePlanningArtifact } from './dynamic-loop-deadline-planning-artifact.js';
export type DynamicLoopDeadlinePlanningArtifactReport = ReturnType<
  typeof compileDynamicLoopDeadlinePlanningArtifact
>;
/** Independently replay the common-policy scenario optimization and bind
 * the exact selected repair paths and declared success threshold. A
 * proven finite-menu target shortfall is not a universal infeasibility. */
export function verifyDynamicLoopDeadlinePlanningArtifact(
  input: DynamicLoopDeadlineRobustPolicyRequest,
  claimed: DynamicLoopDeadlinePlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    v = verifyDynamicLoopDeadlineRobustPolicy(r, c.robustPolicyProof),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!v.certificate) return mismatch('robust deadline policy replay withheld');
  const slots = r.base.representatives.flatMap((rep) =>
      rep.outcomes.map((o) => ({ rep: rep.id, o })),
    ),
    choices = slots.map(({ rep, o }, i) => {
      const a = o.alternatives[v.certificate.selectedAlternativeIndices[i]!]!;
      return {
        representativeId: rep,
        outcomeId: o.id,
        alternativeId: a.id,
        nextRepresentativeId: a.nextRepresentativeId,
        repair: a.repair,
      };
    }),
    digest = createHash('sha256')
      .update(JSON.stringify([r, v.certificate, choices]))
      .digest('hex'),
    met = v.certificate.minimumSuccessEstablishedInEveryDeclaredScenario;
  if (
    p.status !==
      (met
        ? 'compiled-verified-dynamic-loop-deadline-plan'
        : 'certified-dynamic-loop-declared-policy-menu-target-unmet') ||
    JSON.stringify([
      c.artifactDigest,
      c.independentRobustPolicyReplay,
      c.choices,
      c.worstDeclaredScenarioJointSuccess,
      c.minimumSuccessEstablishedInEveryDeclaredScenario,
      c.continuousUncertaintyGuaranteeEstablished,
      c.actualCompilerExecutionEstablished,
      c.hardwareExecuted,
    ]) !==
      JSON.stringify([
        digest,
        v,
        choices,
        v.certificate.maximumWorstScenarioSuccess,
        met,
        false,
        false,
        false,
      ])
  )
    return mismatch('selected repair or finite success scope differs');
  return {
    status: 'verified-dynamic-loop-deadline-planning-artifact' as const,
    certificate: {
      artifactDigest: digest,
      worstDeclaredScenarioJointSuccess: v.certificate.maximumWorstScenarioSuccess,
      minimumSuccessEstablishedInEveryDeclaredScenario: met,
      hardwareExecuted: false as const,
    },
  };
}
