import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  optimizeDynamicLoopDeadlinePolicy,
  type DynamicLoopDeadlinePolicyRequest,
} from './dynamic-loop-deadline-policy.js';
import {
  verifyDynamicLoopDeadlinePolicy,
  type DynamicLoopDeadlinePolicyReport,
} from './dynamic-loop-deadline-policy-replay.js';
type Probability = { readonly numerator: string; readonly denominator: string };
export interface DynamicLoopDeadlineRobustPolicyRequest {
  readonly base: DynamicLoopDeadlinePolicyRequest;
  /** Same complete routing choices and physical branch dispositions;
   * replace initial and per-representative outcome probability vectors. */
  readonly scenarios: ReadonlyArray<{
    readonly id: string;
    readonly initial: DynamicLoopDeadlinePolicyRequest['initial'];
    readonly outcomeProbabilities: ReadonlyArray<readonly Probability[]>;
  }>;
  readonly maxScenarioOptions: number;
  readonly maxTotalWork: number;
}
/** Maximin finite declared-model joint deadline success across a complete
 * finite stationary scenario menu, retaining one common routing policy.
 * Uniform mean scenario success is secondary; no claim about continuous
 * uncertainty, calibration independence, or actual device outcomes. */
export function optimizeDynamicLoopDeadlineRobustPolicy(
  input: DynamicLoopDeadlineRobustPolicyRequest,
) {
  const r = structuredClone(input),
    A = boundedComplexRational(r.base.maxRationalBits),
    scope = 'complete-finite-scenario-maximin-dynamic-loop-deadline-policy' as const,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.scenarios.length, 1, 16) ||
    !safe(r.maxScenarioOptions, 1, 16) ||
    !safe(r.maxTotalWork, 1, 100_000_000) ||
    new Set(r.scenarios.map((x) => x.id)).size !== r.scenarios.length ||
    r.scenarios.some(
      (x) =>
        !x.id ||
        x.outcomeProbabilities.length !== r.base.representatives.length ||
        x.outcomeProbabilities.some(
          (p, i) => p.length !== r.base.representatives[i]!.outcomes.length,
        ),
    )
  )
    throw new RangeError('Invalid bounded robust loop scenario menu');
  if (
    r.scenarios.length > r.maxScenarioOptions ||
    r.scenarios.length * r.base.maxTotalOutcomeTransitions > r.maxTotalWork
  )
    return {
      status: 'dynamic-loop-robust-policy-scenario-work-withheld' as const,
      scope,
      certificate: null,
    };
  const f = (x: Probability) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    ser = serializeSignedRational;
  try {
    const reports: Array<{ id: string; proof: DynamicLoopDeadlinePolicyReport }> = [];
    for (const scenario of r.scenarios) {
      const req = {
          ...r.base,
          initial: scenario.initial,
          representatives: r.base.representatives.map((rep, i) => ({
            ...rep,
            outcomes: rep.outcomes.map((o, j) => ({
              ...o,
              probability: scenario.outcomeProbabilities[i]![j]!,
            })),
          })),
        },
        proof = optimizeDynamicLoopDeadlinePolicy(req),
        v = verifyDynamicLoopDeadlinePolicy(req, proof);
      if (!proof.certificate || !v.certificate)
        return {
          status: 'dynamic-loop-robust-policy-scenario-proof-withheld' as const,
          scope,
          certificate: null,
        };
      reports.push({ id: scenario.id, proof });
    }
    const first = reports[0]!.proof.certificate!,
      rows = [];
    let best: { selection: number[]; worst: SignedRational; mean: SignedRational } | null = null;
    for (let i = 0; i < first.rows.length; i++) {
      const selection = first.rows[i]!.selection,
        byScenario = reports.map(({ id, proof }) => {
          const row = proof.certificate!.rows[i]!;
          if (JSON.stringify(row.selection) !== JSON.stringify(selection))
            throw new Error('Common policy population mismatch');
          return { id, success: row.success };
        }),
        values = byScenario.map((x) => f(x.success)),
        worst = values.reduce((x, y) => (cmp(x, y) <= 0n ? x : y)),
        mean = A.scale(values.reduce(A.add, A.f(0n)), 1n, BigInt(values.length));
      rows.push({ selection, byScenario, worstSuccess: ser(worst), uniformMeanSuccess: ser(mean) });
      if (
        !best ||
        cmp(worst, best.worst) > 0n ||
        (cmp(worst, best.worst) === 0n && cmp(mean, best.mean) > 0n)
      )
        best = { selection, worst, mean };
    }
    if (!best) throw new Error('Complete robust policy population absent');
    const threshold = f(r.base.minimumJointSuccess);
    return {
      status: 'certified-optimal-finite-scenario-robust-loop-deadline-policy' as const,
      scope,
      certificate: {
        scenarioProofs: reports,
        rows,
        selectedAlternativeIndices: best.selection,
        maximumWorstScenarioSuccess: ser(best.worst),
        selectedUniformMeanSuccess: ser(best.mean),
        minimumSuccessEstablishedInEveryDeclaredScenario: cmp(best.worst, threshold) >= 0n,
        completeDeclaredScenarioOptimalityEstablished: true as const,
        continuousUncertaintyGuaranteeEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'dynamic-loop-robust-policy-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
