import type { CssLossScenarioPolicyMenuRequest } from '../../research/css-loss-scenario-policy-menu.js';
import { verifyCssLossScenarioPolicyMenu } from '../../research/css-loss-scenario-policy-menu-replay.js';
import type { compileCssLossScenarioPolicyPlanningArtifact } from './css-loss-scenario-policy-planning-artifact.js';
export type CssLossScenarioPolicyPlanningArtifactReport = ReturnType<
  typeof compileCssLossScenarioPolicyPlanningArtifact
>;
export function verifyCssLossScenarioPolicyPlanningArtifact(
  input: CssLossScenarioPolicyMenuRequest,
  claimed: CssLossScenarioPolicyPlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    mismatch = (reason: string) => ({ status: 'proof-mismatch' as const, reason, artifact: null });
  if (!p.artifact) return { status: 'producer-withheld' as const, artifact: null };
  const v = verifyCssLossScenarioPolicyMenu(r, p.selection);
  if (!v.certificate?.selected || JSON.stringify(v) !== JSON.stringify(p.replay))
    return mismatch('independent original policy menu evidence differs');
  const c = v.certificate,
    a = p.artifact,
    s = v.certificate.selected,
    policy = r.candidates.find((x) => x.id === s.id)!;
  if (
    !Object.is(p.status, 'verified-css-loss-scenario-policy-planning-artifact') ||
    !Object.is(a.hardwareExecuted, false) ||
    !Object.is(
      a.scope,
      'declared-observed-state-loss-policy-and-guarantee-mass-not-device-execution',
    ) ||
    a.selectedPolicyId !== s.id ||
    JSON.stringify(a.policy) !== JSON.stringify(policy.policy) ||
    a.denominator !== c.denominator ||
    a.successLowerNumerator !== s.lowerNumerator ||
    a.successUpperNumerator !== s.upperNumerator ||
    a.unresolvedNumerator !== s.unresolvedNumerator
  )
    return mismatch('materialized observed-state policy or guarantee mass differs');
  return {
    status: 'verified-css-loss-scenario-policy-planning-artifact-replay' as const,
    artifact: {
      selectedPolicyId: s.id,
      successLowerNumerator: s.lowerNumerator,
      denominator: c.denominator,
      hardwareExecuted: false as const,
    },
  };
}
