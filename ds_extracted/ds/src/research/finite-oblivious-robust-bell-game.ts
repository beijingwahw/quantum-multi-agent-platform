import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
type Fraction = { readonly numerator: number | string; readonly denominator: number | string };
export interface FiniteObliviousRobustBellGameRequest {
  readonly actions: ReadonlyArray<{
    readonly id: string;
    readonly ticks: number;
    readonly physicalQubits: number;
  }>;
  readonly scenarios: ReadonlyArray<{
    readonly id: string;
    readonly successByAction: readonly Fraction[];
  }>;
  readonly maximumTicks: number;
  readonly maximumQubitTicks: number;
  readonly maximumPhysicalQubits: number;
  readonly scenarioSelection: 'oblivious-to-random-ticket' | 'can-observe-random-ticket';
  readonly maximumBasisCombinations: number;
  readonly maximumSolveWork: number;
  readonly maxRationalBits: number;
}
/** Exact finite zero-sum first-choice game. Enumerate bounded primal
 * bases then construct an equal-valued dual scenario mixture. Every
 * positive-probability action satisfies all original hard resource caps. */
export function optimizeFiniteObliviousRobustBellGame(input: FiniteObliviousRobustBellGameRequest) {
  const r = structuredClone(input),
    scope =
      'finite-Bell-first-choice-zero-sum-oblivious-vs-ticket-aware-conditional-success' as const,
    A = r.actions.length,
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
    !['oblivious-to-random-ticket', 'can-observe-random-ticket'].includes(r.scenarioSelection)
  )
    throw new RangeError('Invalid bounded finite Bell first-choice game');
  const a = boundedComplexRational(r.maxRationalBits),
    zero = a.f(0n),
    one = a.f(1n),
    f = (x: Fraction) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  const payoff = r.scenarios.map((s) => s.successByAction.map(f));
  if (payoff.some((row) => row.some((x) => x.n < 0n || x.n > x.d)))
    throw new RangeError('Original declared conditional success outside unit interval');
  const admissible = r.actions.map(
      (x) =>
        x.ticks <= r.maximumTicks &&
        x.physicalQubits <= r.maximumPhysicalQubits &&
        BigInt(x.ticks) * BigInt(x.physicalQubits) <= BigInt(r.maximumQubitTicks),
    ),
    valid = admissible.flatMap((v, i) => (v ? [i] : []));
  if (!valid.length)
    return {
      status: 'no-pathwise-resource-admissible-finite-Bell-action' as const,
      scope,
      certificate: null,
    };
  const cmp = (x: SignedRational, y: SignedRational) => a.sub(x, y).n,
    min = (x: SignedRational, y: SignedRational) => (cmp(x, y) <= 0n ? x : y),
    max = (x: SignedRational, y: SignedRational) => (cmp(x, y) >= 0n ? x : y);
  const actionWorst = valid.map((i) => payoff.reduce((worst, row) => min(worst, row[i]!), one)),
    det = actionWorst.reduce(max, zero),
    detAction = valid[actionWorst.findIndex((x) => cmp(x, det) === 0n)]!;
  const dot = (x: readonly SignedRational[], y: readonly SignedRational[]) =>
    x.reduce((s, v, i) => a.add(s, a.mul(v, y[i]!)), zero);
  let work = 0,
    bases = 0;
  const spend = (n = 1) => {
    work += n;
    if (work > r.maximumSolveWork) throw new Error('finite-Bell-game-solve-work-withheld');
  };
  const divide = (x: SignedRational, y: SignedRational) =>
    y.n > 0n ? a.scale(x, y.d, y.n) : a.scale(x, -y.d, -y.n);
  const solve = (rows: SignedRational[][]) => {
    const n = rows.length;
    for (let i = 0; i < n; i++) {
      const p = rows.findIndex((row, j) => j >= i && row[i]!.n !== 0n);
      if (p < 0) return null;
      [rows[i], rows[p]] = [rows[p]!, rows[i]!];
      const pivot = rows[i]![i]!;
      rows[i] = rows[i]!.map((v) => {
        spend();
        return divide(v, pivot);
      });
      for (let j = 0; j < n; j++)
        if (j !== i) {
          const factor = rows[j]![i]!;
          rows[j] = rows[j]!.map((v, k) => {
            spend();
            return a.sub(v, a.mul(factor, rows[i]![k]!));
          });
        }
    }
    return rows.map((row) => row[n]!);
  };
  function* choose(
    items: readonly number[],
    k: number,
    start = 0,
    prefix: number[] = [],
  ): Generator<number[]> {
    if (prefix.length === k) {
      yield prefix;
      return;
    }
    for (let i = start; i <= items.length - (k - prefix.length); i++)
      yield* choose(items, k, i + 1, [...prefix, items[i]!]);
  }
  const basis = () => {
    if (++bases > r.maximumBasisCombinations)
      throw new Error('finite-Bell-game-basis-work-withheld');
    spend();
  };
  const scenarios = Array.from({ length: S }, (_, i) => i);
  let best = det,
    primal = r.actions.map((_, i) => (i === detAction ? one : zero)),
    dual: SignedRational[] | null = null;
  try {
    for (let k = 1; k <= Math.min(valid.length, S); k++)
      for (const actions of choose(valid, k))
        for (const active of choose(scenarios, k)) {
          basis();
          const matrix = [
              Array<SignedRational>(k).fill(one).concat([zero, one]),
              ...active.map((j) => [...actions.map((i) => payoff[j]![i]!), a.f(-1n), zero]),
            ],
            sol = solve(matrix);
          if (!sol) continue;
          const mix = sol.slice(0, k),
            v = sol[k]!;
          if (mix.some((x) => x.n < 0n) || v.n < 0n || v.n > v.d) continue;
          const candidate = r.actions.map(() => zero);
          for (const [j, i] of actions.entries()) candidate[i] = mix[j]!;
          spend(S * A);
          const objective = payoff.reduce((low, row) => min(low, dot(candidate, row)), one);
          if (cmp(objective, v) === 0n && cmp(v, best) > 0n) {
            best = v;
            primal = candidate;
          }
        }
    searchDual: for (let k = 1; k <= Math.min(valid.length, S); k++)
      for (const active of choose(scenarios, k))
        for (const actions of choose(valid, k)) {
          basis();
          const matrix = [
              Array<SignedRational>(k).fill(one).concat([zero, one]),
              ...actions.map((i) => [...active.map((j) => payoff[j]![i]!), a.f(-1n), zero]),
            ],
            sol = solve(matrix);
          if (!sol) continue;
          const mix = sol.slice(0, k),
            v = sol[k]!;
          if (mix.some((x) => x.n < 0n) || cmp(v, best) !== 0n) continue;
          const candidate = r.scenarios.map(() => zero);
          for (const [i, j] of active.entries()) candidate[j] = mix[i]!;
          spend(S * A);
          const upper = valid.reduce(
            (hi, i) =>
              max(
                hi,
                dot(
                  candidate,
                  payoff.map((row) => row[i]!),
                ),
              ),
            zero,
          );
          if (cmp(upper, best) === 0n) {
            dual = candidate;
            break searchDual;
          }
        }
  } catch (error) {
    if (
      error instanceof Error &&
      ['finite-Bell-game-basis-work-withheld', 'finite-Bell-game-solve-work-withheld'].includes(
        error.message,
      )
    )
      return { status: 'finite-Bell-game-work-withheld' as const, scope, certificate: null };
    throw error;
  }
  if (!dual) throw new Error('Exact finite Bell game primal lacks equal-valued dual witness');
  const selected =
      r.scenarioSelection === 'oblivious-to-random-ticket'
        ? primal
        : r.actions.map((_, i) => (i === detAction ? one : zero)),
    guarantee = r.scenarioSelection === 'oblivious-to-random-ticket' ? best : det;
  return {
    status: 'certified-finite-oblivious-robust-Bell-game' as const,
    scope,
    producerDiagnostics: { bases, work },
    certificate: {
      actionIds: r.actions.map((x) => x.id),
      scenarioIds: r.scenarios.map((x) => x.id),
      admissibleActions: admissible,
      obliviousActionProbabilities: primal.map(serializeSignedRational),
      dualScenarioProbabilities: dual.map(serializeSignedRational),
      obliviousWorstScenarioGuarantee: serializeSignedRational(best),
      ticketAwareOptimalActionId: r.actions[detAction]!.id,
      ticketAwareWorstScenarioGuarantee: serializeSignedRational(det),
      selectedActionProbabilities: selected.map(serializeSignedRational),
      selectedWorstScenarioGuarantee: serializeSignedRational(guarantee),
      hardResourceCapsApplyToEveryUsedAction: true as const,
      scenarioDistributionKnown: false as const,
      physicalSuccessProbabilityEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
