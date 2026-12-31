import {
  selectCssLossScenarioRobustPolicyMenu,
  type CssLossScenarioRobustPolicyMenuRequest,
} from '../../research/css-loss-scenario-robust-policy-menu.js';
import { verifyCssLossScenarioRobustPolicyMenu } from '../../research/css-loss-scenario-robust-policy-menu-replay.js';
/** Materialize the original nonanticipative policy whose verified worst
 * scenario-box guarantee meets the declared chance threshold. */
export function compileCssLossScenarioRobustPolicyPlanningArtifact(
  input: CssLossScenarioRobustPolicyMenuRequest,
) {
  const r = structuredClone(input),
    selection = selectCssLossScenarioRobustPolicyMenu(r),
    replay = verifyCssLossScenarioRobustPolicyMenu(r, selection);
  if (!replay.certificate?.selected)
    return {
      status: 'robust-css-loss-policy-plan-withheld' as const,
      selection,
      replay,
      artifact: null,
    };
  const selected = replay.certificate.selected,
    policy = r.candidates.find((x) => x.id === selected.id)!;
  return {
    status: 'verified-css-loss-scenario-robust-policy-planning-artifact' as const,
    selection,
    replay,
    artifact: {
      selectedPolicyId: policy.id,
      policy: policy.policy,
      denominator: replay.certificate.denominator,
      robustSuccessLowerNumerator: selected.lowerNumerator,
      robustSuccessUpperNumerator: selected.upperNumerator,
      hardwareExecuted: false as const,
      scope: 'declared-robust-observed-state-policy-not-device-execution' as const,
    },
  };
}
