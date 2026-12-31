import type {
  CssLossScenarioRobustPolicyRequest,
  certifyCssLossScenarioRobustPolicy,
} from './css-loss-scenario-robust-policy.js';
import { verifyCssLossScenarioPolicyAdmission } from './css-loss-scenario-policy-admission-replay.js';
export type CssLossScenarioRobustPolicyReport = ReturnType<
  typeof certifyCssLossScenarioRobustPolicy
>;
/** Independent exact indicator extrema by complementary capacity identities. */
export function verifyCssLossScenarioRobustPolicy(
  input: CssLossScenarioRobustPolicyRequest,
  claimed: CssLossScenarioRobustPolicyReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    D = r.policy.denominator,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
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
    throw new RangeError('Invalid matched nominal robust scenario box replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const v = verifyCssLossScenarioPolicyAdmission(r.policy, p.proof);
  if (!v.certificate || JSON.stringify(v) !== JSON.stringify(p.replay))
    return mismatch('independent scenario classification evidence differs');
  const classes = p.proof.certificate.evidence.map((x) => x.classification),
    box = r.probabilityBox,
    c = p.certificate;
  const lower = Math.max(
    box.reduce((s, x, i) => s + (classes[i] === 'certified-success' ? x.lowerNumerator : 0), 0),
    D - box.reduce((s, x, i) => s + (classes[i] !== 'certified-success' ? x.upperNumerator : 0), 0),
  );
  const upper = Math.min(
    box.reduce((s, x, i) => s + (classes[i] !== 'certified-failure' ? x.upperNumerator : 0), 0),
    D - box.reduce((s, x, i) => s + (classes[i] === 'certified-failure' ? x.lowerNumerator : 0), 0),
  );
  const witness = (
    x: { masses: readonly number[]; numerator: number },
    possible: boolean,
    value: number,
  ) =>
    x.masses.length === box.length &&
    x.masses.every((m, i) => safe(m, box[i]!.lowerNumerator, box[i]!.upperNumerator)) &&
    x.masses.reduce((s, m) => s + m, 0) === D &&
    x.masses.reduce(
      (s, m, i) =>
        s +
        ((possible ? classes[i] !== 'certified-failure' : classes[i] === 'certified-success')
          ? m
          : 0),
      0,
    ) === value &&
    x.numerator === value;
  const target = r.policy.minimumSuccessNumerator,
    status =
      lower >= target
        ? 'certified-robust-css-loss-scenario-policy-admitted'
        : upper < target
          ? 'certified-robust-css-loss-scenario-policy-insufficient'
          : 'robust-css-loss-scenario-policy-unresolved';
  if (
    p.status !== status ||
    c.denominator !== D ||
    !Object.is(c.hardwareExecuted, false) ||
    !Object.is(
      c.scope,
      'robust-declared-scenario-probability-box-guarantee-not-measured-logical-error-rate',
    ) ||
    !witness(c.lowerWitness, false, lower) ||
    !witness(c.upperWitness, true, upper)
  )
    return mismatch('independent probability-box robust guaranteed mass differs');
  return {
    status: 'verified-css-loss-scenario-robust-policy' as const,
    certificate: {
      admissionStatus: status,
      denominator: D,
      robustSuccessLowerNumerator: lower,
      robustSuccessUpperNumerator: upper,
      hardwareExecuted: false as const,
    },
  };
}
