import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import type {
  FiniteObliviousRobustBellGameRequest,
  optimizeFiniteObliviousRobustBellGame,
} from './finite-oblivious-robust-bell-game.js';
export type FiniteObliviousRobustBellGameReport = ReturnType<
  typeof optimizeFiniteObliviousRobustBellGame
>;
/** Independent primal/dual payoff inequalities prove exact finite minimax
 * value without rerunning the producer basis search. */
export function verifyFiniteObliviousRobustBellGame(
  input: FiniteObliviousRobustBellGameRequest,
  claimed: FiniteObliviousRobustBellGameReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const A = r.actions.length,
      S = r.scenarios.length,
      safe = (x: number, min: number, max = Number.MAX_SAFE_INTEGER) =>
        Number.isSafeInteger(x) && x >= min && x <= max,
      id = (x: string) => typeof x === 'string' && x.trim().length > 0;
    if (
      !safe(A, 1, 6) ||
      !safe(S, 1, 16) ||
      new Set(r.actions.map((x) => x.id)).size !== A ||
      new Set(r.scenarios.map((x) => x.id)).size !== S ||
      r.actions.some((x) => !id(x.id) || !safe(x.ticks, 1) || !safe(x.physicalQubits, 1)) ||
      r.scenarios.some((x) => !id(x.id) || x.successByAction.length !== A) ||
      !safe(r.maximumTicks, 0) ||
      !safe(r.maximumQubitTicks, 0) ||
      !safe(r.maximumPhysicalQubits, 0) ||
      !safe(r.maximumBasisCombinations, 1, 1000000) ||
      !safe(r.maximumSolveWork, 1, 100000000) ||
      !['oblivious-to-random-ticket', 'can-observe-random-ticket'].includes(r.scenarioSelection) ||
      c.obliviousActionProbabilities.length !== A ||
      c.dualScenarioProbabilities.length !== S
    )
      return mismatch('Original declared finite Bell model or distribution dimensions invalid');
    const a = boundedComplexRational(r.maxRationalBits),
      zero = a.f(0n),
      one = a.f(1n),
      f = (x: { numerator: number | string; denominator: number | string }) =>
        a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
      cmp = (x: ReturnType<typeof f>, y: ReturnType<typeof f>) => a.sub(x, y).n,
      min = (x: ReturnType<typeof f>, y: ReturnType<typeof f>) => (cmp(x, y) <= 0n ? x : y),
      max = (x: ReturnType<typeof f>, y: ReturnType<typeof f>) => (cmp(x, y) >= 0n ? x : y);
    const payoff = r.scenarios.map((s) => s.successByAction.map(f)),
      admissible = r.actions.map(
        (x) =>
          x.ticks <= r.maximumTicks &&
          x.physicalQubits <= r.maximumPhysicalQubits &&
          BigInt(x.ticks) * BigInt(x.physicalQubits) <= BigInt(r.maximumQubitTicks),
      ),
      valid = admissible.flatMap((x, i) => (x ? [i] : []));
    if (!valid.length || payoff.some((row) => row.some((x) => x.n < 0n || x.n > x.d)))
      return mismatch('Original conditional success or admissible branch set invalid');
    const primal = c.obliviousActionProbabilities.map(f),
      dual = c.dualScenarioProbabilities.map(f);
    for (const dist of [primal, dual])
      if (dist.some((v) => v.n < 0n || v.n > v.d) || cmp(dist.reduce(a.add, zero), one) !== 0n)
        return mismatch('Original primal or dual probability normalization invalid');
    if (primal.some((v, i) => v.n > 0n && !admissible[i]))
      return mismatch('Original positive action probability violates hard pathwise caps');
    const dot = (x: ReadonlyArray<ReturnType<typeof f>>, y: ReadonlyArray<ReturnType<typeof f>>) =>
      x.reduce((s, v, i) => a.add(s, a.mul(v, y[i]!)), zero);
    const lower = payoff.reduce((low, row) => min(low, dot(primal, row)), one),
      upper = valid.reduce(
        (hi, i) =>
          max(
            hi,
            dot(
              dual,
              payoff.map((row) => row[i]!),
            ),
          ),
        zero,
      );
    if (cmp(lower, upper) !== 0n || cmp(lower, f(c.obliviousWorstScenarioGuarantee)) !== 0n)
      return mismatch('Original finite game primal lower and dual upper do not coincide');
    const actionWorst = valid.map((i) => payoff.reduce((low, row) => min(low, row[i]!), one)),
      det = actionWorst.reduce(max, zero),
      first = valid[actionWorst.findIndex((x) => cmp(x, det) === 0n)]!,
      selected =
        r.scenarioSelection === 'oblivious-to-random-ticket'
          ? primal
          : r.actions.map((_, i) => (i === first ? one : zero)),
      guarantee = r.scenarioSelection === 'oblivious-to-random-ticket' ? lower : det;
    if (
      !Object.is(p.status, 'certified-finite-oblivious-robust-Bell-game') ||
      !Object.is(
        p.scope,
        'finite-Bell-first-choice-zero-sum-oblivious-vs-ticket-aware-conditional-success',
      ) ||
      JSON.stringify([
        c.actionIds,
        c.scenarioIds,
        c.admissibleActions,
        c.ticketAwareOptimalActionId,
        c.ticketAwareWorstScenarioGuarantee,
        c.selectedActionProbabilities,
        c.selectedWorstScenarioGuarantee,
        c.hardResourceCapsApplyToEveryUsedAction,
        c.scenarioDistributionKnown,
        c.physicalSuccessProbabilityEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          r.actions.map((x) => x.id),
          r.scenarios.map((x) => x.id),
          admissible,
          r.actions[first]!.id,
          serializeSignedRational(det),
          selected.map(serializeSignedRational),
          serializeSignedRational(guarantee),
          true,
          false,
          false,
          false,
        ])
    )
      return mismatch('Original finite Bell game guarantee or observational scope differs');
    return {
      status: 'verified-finite-oblivious-robust-Bell-game' as const,
      certificate: {
        selectedActionProbabilities: selected.map(serializeSignedRational),
        selectedWorstScenarioGuarantee: serializeSignedRational(guarantee),
        obliviousWorstScenarioGuarantee: serializeSignedRational(lower),
        ticketAwareWorstScenarioGuarantee: serializeSignedRational(det),
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
