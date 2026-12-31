import {
  selectCssLossScenarioPolicyMenu,
  type CssLossScenarioPolicyMenuRequest,
} from '../../research/css-loss-scenario-policy-menu.js';
import { verifyCssLossScenarioPolicyMenu } from '../../research/css-loss-scenario-policy-menu-replay.js';
/** Materialize only a selected independently verified nonanticipative
 * policy table whose exact declared guaranteed mass meets the target. */
export function compileCssLossScenarioPolicyPlanningArtifact(
  input: CssLossScenarioPolicyMenuRequest,
) {
  const r = structuredClone(input),
    selection = selectCssLossScenarioPolicyMenu(r),
    replay = verifyCssLossScenarioPolicyMenu(r, selection);
  if (!replay.certificate?.selected)
    return {
      status: 'css-loss-scenario-policy-plan-withheld' as const,
      selection,
      replay,
      artifact: null,
    };
  const selected = replay.certificate.selected,
    policy = r.candidates.find((c) => c.id === selected.id)!;
  return {
    status: 'verified-css-loss-scenario-policy-planning-artifact' as const,
    selection,
    replay,
    artifact: {
      selectedPolicyId: policy.id,
      policy: policy.policy,
      denominator: replay.certificate.denominator,
      successLowerNumerator: selected.lowerNumerator,
      successUpperNumerator: selected.upperNumerator,
      unresolvedNumerator: selected.unresolvedNumerator,
      hardwareExecuted: false as const,
      scope: 'declared-observed-state-loss-policy-and-guarantee-mass-not-device-execution' as const,
    },
  };
}
