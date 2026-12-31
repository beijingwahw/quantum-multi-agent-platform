import type { CssLossScenarioRobustPolicyMenuRequest } from '../../research/css-loss-scenario-robust-policy-menu.js';
import { verifyCssLossScenarioRobustPolicyMenu } from '../../research/css-loss-scenario-robust-policy-menu-replay.js';
import type { compileCssLossScenarioRobustPolicyPlanningArtifact } from './css-loss-scenario-robust-policy-planning-artifact.js';
export type CssLossScenarioRobustPolicyPlanningArtifactReport = ReturnType<
  typeof compileCssLossScenarioRobustPolicyPlanningArtifact
>;
export function verifyCssLossScenarioRobustPolicyPlanningArtifact(
  input: CssLossScenarioRobustPolicyMenuRequest,
  claimed: CssLossScenarioRobustPolicyPlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    mismatch = (reason: string) => ({ status: 'proof-mismatch' as const, reason, artifact: null });
  if (!p.artifact) return { status: 'producer-withheld' as const, artifact: null };
  const v = verifyCssLossScenarioRobustPolicyMenu(r, p.selection);
  if (!v.certificate?.selected || JSON.stringify(v) !== JSON.stringify(p.replay))
    return mismatch('independent robust loss policy menu differs');
  const s = v.certificate.selected,
    a = p.artifact,
    policy = r.candidates.find((x) => x.id === s.id)!;
  if (
    !Object.is(p.status, 'verified-css-loss-scenario-robust-policy-planning-artifact') ||
    !Object.is(a.scope, 'declared-robust-observed-state-policy-not-device-execution') ||
    !Object.is(a.hardwareExecuted, false) ||
    a.selectedPolicyId !== s.id ||
    a.denominator !== v.certificate.denominator ||
    a.robustSuccessLowerNumerator !== s.lowerNumerator ||
    a.robustSuccessUpperNumerator !== s.upperNumerator ||
    JSON.stringify(a.policy) !== JSON.stringify(policy.policy)
  )
    return mismatch('materialized robust selected policy or guarantee bracket differs');
  return {
    status: 'verified-css-loss-scenario-robust-policy-planning-artifact-replay' as const,
    artifact: {
      selectedPolicyId: s.id,
      robustSuccessLowerNumerator: s.lowerNumerator,
      denominator: a.denominator,
      hardwareExecuted: false as const,
    },
  };
}
