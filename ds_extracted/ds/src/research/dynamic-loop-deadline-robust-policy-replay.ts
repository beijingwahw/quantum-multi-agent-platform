import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyDynamicLoopDeadlinePolicy } from './dynamic-loop-deadline-policy-replay.js';
import type {
  DynamicLoopDeadlineRobustPolicyRequest,
  optimizeDynamicLoopDeadlineRobustPolicy,
} from './dynamic-loop-deadline-robust-policy.js';
export type DynamicLoopDeadlineRobustPolicyReport = ReturnType<
  typeof optimizeDynamicLoopDeadlineRobustPolicy
>;
/** Independently replay every full stationary scenario policy census,
 * compare the same policy column across all scenarios, and maximize the
 * minimum exact success probability with a uniform-mean secondary tie. */
export function verifyDynamicLoopDeadlineRobustPolicy(
  input: DynamicLoopDeadlineRobustPolicyRequest,
  claimed: DynamicLoopDeadlineRobustPolicyReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    A = boundedComplexRational(r.base.maxRationalBits),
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
    throw new RangeError('Invalid bounded robust loop scenario replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    ser = serializeSignedRational;
  if (
    r.scenarios.length > r.maxScenarioOptions ||
    r.scenarios.length * r.base.maxTotalOutcomeTransitions > r.maxTotalWork ||
    c.scenarioProofs.length !== r.scenarios.length
  )
    return mismatch('complete scenario work/population differs');
  try {
    for (const [i, scenario] of r.scenarios.entries()) {
      const record = c.scenarioProofs[i]!;
      const reps = r.base.representatives.map((rep, j) => ({
        ...rep,
        outcomes: rep.outcomes.map((o, k) => ({
          ...o,
          probability: scenario.outcomeProbabilities[j]![k]!,
        })),
      }));
      if (
        record.id !== scenario.id ||
        !verifyDynamicLoopDeadlinePolicy(
          { ...r.base, initial: scenario.initial, representatives: reps },
          record.proof,
        ).certificate
      )
        return mismatch('scenario policy census replay withheld');
    }
    const first = c.scenarioProofs[0]!.proof.certificate!;
    if (
      c.rows.length !== first.rows.length ||
      c.scenarioProofs.some((x) => x.proof.certificate?.rows.length !== first.rows.length)
    )
      return mismatch('complete common policy columns differ');
    let selected: number[] | null = null,
      bestMin = A.f(0n),
      bestMean = A.f(0n);
    for (const [i, row] of first.rows.entries()) {
      const byScenario = [];
      let minimum: SignedRational | null = null,
        sum = A.f(0n);
      for (const record of c.scenarioProofs) {
        const q = record.proof.certificate!.rows[i]!;
        if (JSON.stringify(q.selection) !== JSON.stringify(row.selection))
          return mismatch('policy identity changes across scenarios');
        const value = f(q.success);
        if (minimum === null || cmp(value, minimum) < 0n) minimum = value;
        sum = A.add(sum, value);
        byScenario.push({ id: record.id, success: q.success });
      }
      if (minimum === null) return mismatch('empty scenario column');
      const mean = A.scale(sum, 1n, BigInt(r.scenarios.length));
      if (
        JSON.stringify(c.rows[i]) !==
        JSON.stringify({
          selection: row.selection,
          byScenario,
          worstSuccess: ser(minimum),
          uniformMeanSuccess: ser(mean),
        })
      )
        return mismatch('scenario-wise worst or mean success differs');
      if (
        selected === null ||
        cmp(minimum, bestMin) > 0n ||
        (cmp(minimum, bestMin) === 0n && cmp(mean, bestMean) > 0n)
      ) {
        selected = row.selection;
        bestMin = minimum;
        bestMean = mean;
      }
    }
    const threshold = f(r.base.minimumJointSuccess),
      met = cmp(bestMin, threshold) >= 0n;
    if (
      !selected ||
      JSON.stringify([
        c.selectedAlternativeIndices,
        c.maximumWorstScenarioSuccess,
        c.selectedUniformMeanSuccess,
        c.minimumSuccessEstablishedInEveryDeclaredScenario,
        c.completeDeclaredScenarioOptimalityEstablished,
        c.continuousUncertaintyGuaranteeEstablished,
        c.hardwareExecuted,
      ]) !== JSON.stringify([selected, ser(bestMin), ser(bestMean), met, true, false, false])
    )
      return mismatch('robust common-policy optimum or scope differs');
    return {
      status: 'verified-optimal-finite-scenario-robust-loop-deadline-policy' as const,
      certificate: {
        selectedAlternativeIndices: selected,
        maximumWorstScenarioSuccess: ser(bestMin),
        minimumSuccessEstablishedInEveryDeclaredScenario: met,
        continuousUncertaintyGuaranteeEstablished: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'dynamic-loop-robust-policy-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
