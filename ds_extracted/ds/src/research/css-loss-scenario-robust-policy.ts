import {
  certifyCssLossScenarioPolicyAdmission,
  type CssLossScenarioPolicyAdmissionRequest,
} from './css-loss-scenario-policy-admission.js';
import { verifyCssLossScenarioPolicyAdmission } from './css-loss-scenario-policy-admission-replay.js';
export interface CssLossScenarioRobustPolicyRequest {
  readonly policy: CssLossScenarioPolicyAdmissionRequest;
  readonly probabilityBox: ReadonlyArray<{
    readonly id: string;
    readonly lowerNumerator: number;
    readonly upperNumerator: number;
  }>;
}
/** Exact probability-box/simplex robust guaranteed success mass. Unresolved
 * scenarios are counted only in the possible upper success indicator. */
export function certifyCssLossScenarioRobustPolicy(input: CssLossScenarioRobustPolicyRequest) {
  const r = structuredClone(input),
    D = r.policy.denominator,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(D, 1, 1000000) ||
    r.probabilityBox.length !== r.policy.scenarios.length ||
    r.probabilityBox.some(
      (x, i) =>
        x.id !== r.policy.scenarios[i]!.id ||
        !safe(x.lowerNumerator, 0, D) ||
        !safe(x.upperNumerator, x.lowerNumerator, D) ||
        r.policy.scenarios[i]!.weightNumerator < x.lowerNumerator ||
        r.policy.scenarios[i]!.weightNumerator > x.upperNumerator,
    )
  )
    throw new RangeError('Invalid matched nominal loss scenario probability box');
  const proof = certifyCssLossScenarioPolicyAdmission(r.policy),
    replay = verifyCssLossScenarioPolicyAdmission(r.policy, proof);
  if (!replay.certificate)
    return {
      status: 'css-loss-scenario-robust-policy-withheld' as const,
      proof,
      replay,
      certificate: null,
    };
  const classes = proof.certificate.evidence.map((x) => x.classification);
  const lower = r.probabilityBox.map((x) => x.lowerNumerator),
    upper = r.probabilityBox.map((x) => x.upperNumerator),
    sum = lower.reduce((a, b) => a + b, 0);
  if (sum > D || upper.reduce((a, b) => a + b, 0) < D)
    throw new RangeError('Infeasible scenario probability simplex box');
  const extremum = (possible: boolean) => {
    const indicator = classes.map((c) =>
        possible ? c !== 'certified-failure' : c === 'certified-success',
      ),
      order = indicator
        .map((_, i) => i)
        .sort((a, b) =>
          possible
            ? Number(indicator[b]) - Number(indicator[a]) || a - b
            : Number(indicator[a]) - Number(indicator[b]) || a - b,
        );
    const masses = [...lower];
    let left = D - sum;
    for (const i of order) {
      const assign = Math.min(left, upper[i]! - masses[i]!);
      masses[i] = masses[i]! + assign;
      left -= assign;
    }
    if (left !== 0) throw new Error('Scenario probability simplex allocation invariant');
    return { masses, numerator: masses.reduce((s, x, i) => s + (indicator[i] ? x : 0), 0) };
  };
  const lowerWitness = extremum(false),
    upperWitness = extremum(true),
    target = r.policy.minimumSuccessNumerator;
  return {
    status:
      lowerWitness.numerator >= target
        ? ('certified-robust-css-loss-scenario-policy-admitted' as const)
        : upperWitness.numerator < target
          ? ('certified-robust-css-loss-scenario-policy-insufficient' as const)
          : ('robust-css-loss-scenario-policy-unresolved' as const),
    proof,
    replay,
    certificate: {
      denominator: D,
      lowerWitness,
      upperWitness,
      hardwareExecuted: false as const,
      scope:
        'robust-declared-scenario-probability-box-guarantee-not-measured-logical-error-rate' as const,
    },
  };
}
