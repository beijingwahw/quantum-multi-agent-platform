import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyDynamicLoopDeadlineAdaptivePolicy } from './dynamic-loop-deadline-adaptive-policy-replay.js';
import type {
  DynamicLoopDeadlineRobustAdaptiveRequest,
  certifyDynamicLoopDeadlineRobustAdaptive,
} from './dynamic-loop-deadline-robust-adaptive.js';
export type DynamicLoopDeadlineRobustAdaptiveReport = ReturnType<
  typeof certifyDynamicLoopDeadlineRobustAdaptive
>;
interface State {
  readonly representative: number;
  readonly remainingIterations: number;
  readonly remainingSwaps: number;
}
/** Independently reconstruct all-alternatives reachable state closure
 * and enumerate the common lookup population. Evaluate each candidate
 * forward by exact probability masses rather than the backward DP. */
export function verifyDynamicLoopDeadlineRobustAdaptive(
  input: DynamicLoopDeadlineRobustAdaptiveRequest,
  claimed: DynamicLoopDeadlineRobustAdaptiveReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    m = r.adaptive.model,
    H = r.adaptive.maximumIterations,
    B = r.adaptive.maximumSwaps,
    A = boundedComplexRational(m.maxRationalBits),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.scenarios.length, 1, 16) ||
    new Set(r.scenarios.map((x) => x.id)).size !== r.scenarios.length ||
    r.scenarios.some(
      (x) =>
        !x.id ||
        x.outcomeProbabilities.length !== m.representatives.length ||
        x.outcomeProbabilities.some((y, i) => y.length !== m.representatives[i]!.outcomes.length),
    ) ||
    !safe(r.maximumPolicies, 1, 10000) ||
    !safe(r.maximumEvaluationWork, 1, 100000000)
  )
    throw new RangeError('Invalid robust adaptive replay scenario menu');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    zero = A.f(0n),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (a: SignedRational, b: SignedRational) => a.n * b.d - b.n * a.d,
    threshold = f(r.minimumWorstScenarioSuccess);
  if (
    threshold.n < 0n ||
    threshold.n > threshold.d ||
    c.scenarioProofs.length !== r.scenarios.length
  )
    return mismatch('scenario count or threshold differs');
  try {
    for (const [i, s] of r.scenarios.entries()) {
      const evidence = c.scenarioProofs[i]!,
        model = {
          ...m,
          initial: s.initial,
          representatives: m.representatives.map((rep, j) => ({
            ...rep,
            outcomes: rep.outcomes.map((o, k) => ({
              ...o,
              probability: s.outcomeProbabilities[j]![k]!,
            })),
          })),
        },
        replay = verifyDynamicLoopDeadlineAdaptivePolicy({ ...r.adaptive, model }, evidence.proof);
      if (
        evidence.id !== s.id ||
        !replay.certificate ||
        JSON.stringify(replay) !== JSON.stringify(evidence.replay)
      )
        return mismatch('scenario physical route or Bellman evidence differs');
    }
    const ids = new Map(m.representatives.map((x, i) => [x.id, i])),
      key = (s: State) => s.remainingIterations + ':' + s.remainingSwaps + ':' + s.representative,
      closure = new Map<string, State>();
    function visit(state: State) {
      const k = key(state);
      if (closure.has(k)) return;
      closure.set(k, state);
      if (state.remainingIterations === 1) return;
      const rep = m.representatives[state.representative]!;
      for (const o of rep.outcomes)
        for (const a of o.alternatives) {
          const cost = rep.bodySwaps + a.repair.length;
          if (a.nextRepresentativeId !== null && cost <= state.remainingSwaps)
            visit({
              representative: ids.get(a.nextRepresentativeId)!,
              remainingIterations: state.remainingIterations - 1,
              remainingSwaps: state.remainingSwaps - cost,
            });
        }
    }
    for (const s of r.scenarios)
      for (const i of s.initial)
        visit({
          representative: ids.get(i.representativeId)!,
          remainingIterations: H,
          remainingSwaps: B,
        });
    const states = [...closure.values()].sort(
        (a, b) =>
          a.remainingIterations - b.remainingIterations ||
          a.remainingSwaps - b.remainingSwaps ||
          a.representative - b.representative,
      ),
      cells = states.flatMap((s) =>
        m.representatives[s.representative]!.outcomes.map((o, index) => ({
          ...s,
          outcomeIndex: index,
          alternativeCount: o.alternatives.length,
        })),
      ),
      indexByKey = new Map(cells.map((s, i) => [key(s) + ':' + s.outcomeIndex, i]));
    let count = 1n;
    for (const x of cells) {
      count *= BigInt(x.alternativeCount);
      if (count > BigInt(r.maximumPolicies)) return mismatch('complete policy cap exceeded');
    }
    if (
      count * BigInt(r.scenarios.length) * BigInt(cells.length) > BigInt(r.maximumEvaluationWork) ||
      c.rows.length !== Number(count) ||
      JSON.stringify([c.reachableStates, c.decisionCells]) !== JSON.stringify([states, cells])
    )
      return mismatch('complete reachable state/policy census differs');
    const probs = r.scenarios.map((s) => s.outcomeProbabilities.map((row) => row.map(f))),
      init = r.scenarios.map((s) =>
        s.initial.map((x) => ({
          representative: ids.get(x.representativeId)!,
          remainingIterations: H,
          remainingSwaps: B,
          probability: f(x.probability),
        })),
      );
    const evaluate = (selection: number[], i: number) => {
      let active = new Map<string, { state: State; mass: SignedRational }>(),
        success = zero;
      for (const x of init[i]!)
        active.set(key(x), {
          state: { representative: x.representative, remainingIterations: H, remainingSwaps: B },
          mass: x.probability,
        });
      for (let h = H; h >= 1; h--) {
        const next = new Map<string, { state: State; mass: SignedRational }>();
        for (const { state, mass } of active.values()) {
          const rep = m.representatives[state.representative]!;
          for (const [j, o] of rep.outcomes.entries()) {
            const a = o.alternatives[selection[indexByKey.get(key(state) + ':' + j)!]!]!,
              cost = rep.bodySwaps + a.repair.length,
              weight = A.mul(mass, probs[i]![state.representative]![j]!);
            if (cost > state.remainingSwaps) continue;
            if (a.nextRepresentativeId === null) {
              success = A.add(success, weight);
              continue;
            }
            if (h === 1) continue;
            const dest = {
                representative: ids.get(a.nextRepresentativeId)!,
                remainingIterations: h - 1,
                remainingSwaps: state.remainingSwaps - cost,
              },
              k = key(dest);
            next.set(k, { state: dest, mass: A.add(next.get(k)?.mass ?? zero, weight) });
          }
        }
        active = next;
      }
      return success;
    };
    const selected = Array<number>(cells.length).fill(0);
    let best: { selection: number[]; worst: SignedRational; mean: SignedRational } | null = null;
    for (let row = 0; row < Number(count); row++) {
      const values = r.scenarios.map((_, i) => evaluate(selected, i)),
        worst = values.reduce((a, b) => (cmp(a, b) <= 0n ? a : b)),
        mean = A.scale(values.reduce(A.add, zero), 1n, BigInt(values.length)),
        expected = {
          selection: [...selected],
          successByScenario: r.scenarios.map((s, i) => ({
            id: s.id,
            success: serializeSignedRational(values[i]!),
          })),
          worstSuccess: serializeSignedRational(worst),
          uniformMeanSuccess: serializeSignedRational(mean),
        };
      if (JSON.stringify(c.rows[row]) !== JSON.stringify(expected))
        return mismatch('forward scenario success census differs');
      if (
        !best ||
        cmp(worst, best.worst) > 0n ||
        (cmp(worst, best.worst) === 0n && cmp(mean, best.mean) > 0n)
      )
        best = { selection: [...selected], worst, mean };
      for (let j = 0; j < cells.length; j++) {
        selected[j] = selected[j]! + 1;
        if (selected[j]! < cells[j]!.alternativeCount) break;
        selected[j] = 0;
      }
    }
    if (!best) return mismatch('missing optimum');
    if (
      !Object.is(p.status, 'certified-optimal-finite-scenario-robust-adaptive-deadline') ||
      !Object.is(p.scope, 'complete-finite-scenario-maximin-adaptive-dynamic-loop-deadline') ||
      JSON.stringify([
        c.selectedAlternativeIndices,
        c.maximumWorstScenarioSuccess,
        c.selectedUniformMeanSuccess,
        c.minimumSuccessEstablishedInEveryDeclaredScenario,
        c.completeDeterministicLookupOptimalityEstablished,
        c.continuousOrHistoryDependentUncertaintyGuaranteeEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          best.selection,
          serializeSignedRational(best.worst),
          serializeSignedRational(best.mean),
          cmp(best.worst, threshold) >= 0n,
          true,
          false,
          false,
        ])
    )
      return mismatch('complete common policy maximin optimum differs');
    return {
      status: 'verified-optimal-finite-scenario-robust-adaptive-deadline' as const,
      certificate: {
        selectedAlternativeIndices: best.selection,
        maximumWorstScenarioSuccess: serializeSignedRational(best.worst),
        minimumSuccessEstablishedInEveryDeclaredScenario: cmp(best.worst, threshold) >= 0n,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'robust-adaptive-replay-integer-budget-withheld' as const,
        certificate: null,
      };
    throw e;
  }
}
