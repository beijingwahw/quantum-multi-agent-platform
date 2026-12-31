import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyDynamicLoopDeadlineRobustAdaptive } from './dynamic-loop-deadline-robust-adaptive-replay.js';
import type {
  DynamicLoopDeadlineMixedRobustAdaptiveRequest,
  certifyDynamicLoopDeadlineMixedRobustAdaptive,
} from './dynamic-loop-deadline-mixed-robust-adaptive.js';
export type DynamicLoopDeadlineMixedRobustAdaptiveReport = ReturnType<
  typeof certifyDynamicLoopDeadlineMixedRobustAdaptive
>;
/** Independently verify the finite deterministic payoff census and matching
 * primal/dual witnesses by weak duality, without repeating the basis search. */
export function verifyDynamicLoopDeadlineMixedRobustAdaptive(
  input: DynamicLoopDeadlineMixedRobustAdaptiveRequest,
  claimed: DynamicLoopDeadlineMixedRobustAdaptiveReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (
    !Number.isSafeInteger(r.maximumBasisWork) ||
    r.maximumBasisWork < 1 ||
    r.maximumBasisWork > 100000000
  )
    throw new RangeError('Invalid mixed robust adaptive replay work');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    d = c.deterministicProof.certificate,
    replay = verifyDynamicLoopDeadlineRobustAdaptive(r.deterministic, c.deterministicProof),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !replay.certificate ||
    Object.is(d, null) ||
    JSON.stringify(replay) !== JSON.stringify(c.independentDeterministicReplay)
  )
    return mismatch('deterministic policy payoff census differs');
  const A = boundedComplexRational(r.deterministic.adaptive.model.maxRationalBits),
    zero = A.f(0n),
    one = A.f(1n),
    parse = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d;
  try {
    const s = r.deterministic.scenarios.length,
      n = d.rows.length,
      validate = (
        entries: ReadonlyArray<{
          index: number;
          weight: { numerator: string; denominator: string };
        }>,
        size: number,
      ) => {
        if (
          !entries.length ||
          entries.length > size ||
          new Set(entries.map((x) => x.index)).size !== entries.length ||
          entries.some((x) => !Number.isSafeInteger(x.index) || x.index < 0 || x.index >= size)
        )
          return null;
        const parsed = entries.map((x) => ({ index: x.index, weight: parse(x.weight) }));
        if (
          parsed.some((x) => x.weight.n < 0n) ||
          cmp(
            parsed.reduce((sum, x) => A.add(sum, x.weight), zero),
            one,
          ) !== 0n
        )
          return null;
        return parsed;
      },
      primal = validate(
        c.privateLookupMixture.map((x) => ({ index: x.policyIndex, weight: x.weight })),
        n,
      ),
      dual = validate(
        c.dualScenarioMixture.map((x) => ({ index: x.scenarioIndex, weight: x.weight })),
        s,
      );
    if (!primal || !dual || primal.length > Math.min(n, s) || dual.length > Math.min(n, s))
      return mismatch('mixture population or probability normalization differs');
    const value = parse(c.maximumWorstScenarioSuccess),
      values = Array.from({ length: s }, (_, j) =>
        primal.reduce(
          (sum, x) =>
            A.add(sum, A.mul(x.weight, parse(d.rows[x.index]!.successByScenario[j]!.success))),
          zero,
        ),
      ),
      upper = d.rows.map((row) =>
        dual.reduce(
          (sum, x) => A.add(sum, A.mul(x.weight, parse(row.successByScenario[x.index]!.success))),
          zero,
        ),
      );
    if (
      value.n < 0n ||
      cmp(value, one) > 0n ||
      values.some((x) => cmp(x, value) < 0n) ||
      upper.some((x) => cmp(x, value) > 0n)
    )
      return mismatch('primal lower or dual upper optimality inequality fails');
    if (
      JSON.stringify([
        p.status,
        p.scope,
        c.guaranteedSuccessByScenario,
        c.minimumSuccessEstablishedInEveryDeclaredScenario,
        c.fixedScenarioIndependentOfPrivateSampleRequired,
        c.adaptiveAdversaryGuaranteeEstablished,
        c.hardwareExecuted,
      ]) !==
      JSON.stringify([
        'certified-optimal-finite-scenario-mixed-robust-adaptive-deadline',
        'finite-fixed-scenario-private-mixed-adaptive-dynamic-loop-deadline',
        values.map(serializeSignedRational),
        cmp(value, parse(r.deterministic.minimumWorstScenarioSuccess)) >= 0n,
        true,
        false,
        false,
      ])
    )
      return mismatch('mixed success or assumption claim differs');
    // Basis enumeration counters describe the producer search, not the
    // mathematical witness; only their declared resource bounds are checked.
    if (
      !Number.isSafeInteger(c.basisWorkUsed) ||
      c.basisWorkUsed < 1 ||
      c.basisWorkUsed > r.maximumBasisWork
    )
      return mismatch('claimed basis work exceeds declared bound');
    return {
      status: 'verified-optimal-finite-scenario-mixed-robust-adaptive-deadline' as const,
      certificate: {
        maximumWorstScenarioSuccess: serializeSignedRational(value),
        guaranteedSuccessByScenario: values.map(serializeSignedRational),
        minimumSuccessEstablishedInEveryDeclaredScenario:
          cmp(value, parse(r.deterministic.minimumWorstScenarioSuccess)) >= 0n,
        basisEnumerationTraceAuthenticated: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'mixed-robust-adaptive-replay-integer-budget-withheld' as const,
        certificate: null,
      };
    throw e;
  }
}
