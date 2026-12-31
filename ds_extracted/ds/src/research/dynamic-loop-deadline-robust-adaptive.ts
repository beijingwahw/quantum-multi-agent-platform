import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  certifyDynamicLoopDeadlineAdaptivePolicy,
  type DynamicLoopDeadlineAdaptivePolicyRequest,
} from './dynamic-loop-deadline-adaptive-policy.js';
import { verifyDynamicLoopDeadlineAdaptivePolicy } from './dynamic-loop-deadline-adaptive-policy-replay.js';
type Probability = { readonly numerator: string; readonly denominator: string };
export interface DynamicLoopDeadlineRobustAdaptiveRequest {
  readonly adaptive: DynamicLoopDeadlineAdaptivePolicyRequest;
  readonly scenarios: ReadonlyArray<{
    readonly id: string;
    readonly initial: DynamicLoopDeadlineAdaptivePolicyRequest['model']['initial'];
    readonly outcomeProbabilities: ReadonlyArray<readonly Probability[]>;
  }>;
  readonly minimumWorstScenarioSuccess: Probability;
  readonly maximumPolicies: number;
  readonly maximumEvaluationWork: number;
}
export interface DynamicLoopRobustAdaptiveState {
  readonly representative: number;
  readonly remainingIterations: number;
  readonly remainingSwaps: number;
}
/** Complete finite maximin deterministic common adaptive lookup on the
 * all-alternatives reachable state closure. Scenario is fixed but
 * unknown; the lookup depends on representative, observed outcome and
 * remaining resources, not scenario identity or arbitrary history. */
export function certifyDynamicLoopDeadlineRobustAdaptive(
  input: DynamicLoopDeadlineRobustAdaptiveRequest,
) {
  const r = structuredClone(input),
    m = r.adaptive.model,
    H = r.adaptive.maximumIterations,
    B = r.adaptive.maximumSwaps,
    A = boundedComplexRational(m.maxRationalBits),
    scope = 'complete-finite-scenario-maximin-adaptive-dynamic-loop-deadline' as const,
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
    throw new RangeError('Invalid robust adaptive scenario menu');
  const f = (x: Probability) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (a: SignedRational, b: SignedRational) => a.n * b.d - b.n * a.d,
    zero = A.f(0n),
    one = A.f(1n),
    threshold = f(r.minimumWorstScenarioSuccess);
  if (threshold.n < 0n || threshold.n > threshold.d)
    throw new RangeError('Invalid robust adaptive target');
  try {
    const scenarios = [];
    for (const s of r.scenarios) {
      const model = {
          ...m,
          initial: s.initial,
          representatives: m.representatives.map((rep, i) => ({
            ...rep,
            outcomes: rep.outcomes.map((o, j) => ({
              ...o,
              probability: s.outcomeProbabilities[i]![j]!,
            })),
          })),
        },
        request = { ...r.adaptive, model },
        proof = certifyDynamicLoopDeadlineAdaptivePolicy(request),
        replay = verifyDynamicLoopDeadlineAdaptivePolicy(request, proof);
      if (!proof.certificate || !replay.certificate)
        return {
          status: 'robust-adaptive-scenario-proof-withheld' as const,
          scope,
          certificate: null,
        };
      scenarios.push({ id: s.id, proof, replay });
    }
    const ids = new Map(m.representatives.map((x, i) => [x.id, i])),
      key = (s: DynamicLoopRobustAdaptiveState) =>
        s.remainingIterations + ':' + s.remainingSwaps + ':' + s.representative,
      queue: DynamicLoopRobustAdaptiveState[] = [],
      seen = new Set<string>(),
      add = (s: DynamicLoopRobustAdaptiveState) => {
        const k = key(s);
        if (!seen.has(k)) {
          seen.add(k);
          queue.push(s);
        }
      };
    for (const s of r.scenarios)
      for (const i of s.initial)
        add({
          representative: ids.get(i.representativeId)!,
          remainingIterations: H,
          remainingSwaps: B,
        });
    for (const state of queue) {
      const rep = m.representatives[state.representative]!;
      for (const o of rep.outcomes)
        for (const a of o.alternatives) {
          const cost = rep.bodySwaps + a.repair.length;
          if (
            cost <= state.remainingSwaps &&
            state.remainingIterations > 1 &&
            a.nextRepresentativeId !== null
          )
            add({
              representative: ids.get(a.nextRepresentativeId)!,
              remainingIterations: state.remainingIterations - 1,
              remainingSwaps: state.remainingSwaps - cost,
            });
        }
    }
    queue.sort(
      (a, b) =>
        a.remainingIterations - b.remainingIterations ||
        a.remainingSwaps - b.remainingSwaps ||
        a.representative - b.representative,
    );
    const cells = queue.flatMap((state) =>
        m.representatives[state.representative]!.outcomes.map((o, index) => ({
          ...state,
          outcomeIndex: index,
          alternativeCount: o.alternatives.length,
        })),
      ),
      cellIndex = new Map(cells.map((cell, i) => [key(cell) + ':' + cell.outcomeIndex, i]));
    let population = 1n;
    for (const c of cells) {
      population *= BigInt(c.alternativeCount);
      if (population > BigInt(r.maximumPolicies))
        return { status: 'robust-adaptive-policy-cap-withheld' as const, scope, certificate: null };
    }
    if (
      population * BigInt(r.scenarios.length) * BigInt(cells.length) >
      BigInt(r.maximumEvaluationWork)
    )
      return {
        status: 'robust-adaptive-evaluation-work-withheld' as const,
        scope,
        certificate: null,
      };
    const P = r.scenarios.map((s) => s.outcomeProbabilities.map((row) => row.map(f))),
      initial = r.scenarios.map((s) =>
        s.initial.map((x) => ({ idx: ids.get(x.representativeId)!, p: f(x.probability) })),
      );
    const rows = [];
    let best: { selection: number[]; worst: SignedRational; mean: SignedRational } | null = null;
    for (let index = 0; index < Number(population); index++) {
      let x = index;
      const selection = cells.map((c) => {
        const choice = x % c.alternativeCount;
        x = Math.floor(x / c.alternativeCount);
        return choice;
      });
      const values = r.scenarios.map((_, si) => {
          const memo = new Map<string, SignedRational>();
          for (const state of queue) {
            const rep = m.representatives[state.representative]!;
            const success = rep.outcomes.reduce((sum, o, oi) => {
              const a = o.alternatives[selection[cellIndex.get(key(state) + ':' + oi)!]!]!,
                cost = rep.bodySwaps + a.repair.length;
              const branch =
                cost > state.remainingSwaps
                  ? zero
                  : a.nextRepresentativeId === null
                    ? one
                    : state.remainingIterations === 1
                      ? zero
                      : memo.get(
                          key({
                            representative: ids.get(a.nextRepresentativeId)!,
                            remainingIterations: state.remainingIterations - 1,
                            remainingSwaps: state.remainingSwaps - cost,
                          }),
                        )!;
              return A.add(sum, A.mul(P[si]![state.representative]![oi]!, branch));
            }, zero);
            memo.set(key(state), success);
          }
          return initial[si]!.reduce(
            (sum, i) =>
              A.add(
                sum,
                A.mul(
                  i.p,
                  memo.get(
                    key({ representative: i.idx, remainingIterations: H, remainingSwaps: B }),
                  )!,
                ),
              ),
            zero,
          );
        }),
        worst = values.reduce((a, b) => (cmp(a, b) <= 0n ? a : b)),
        mean = A.scale(values.reduce(A.add, zero), 1n, BigInt(values.length));
      rows.push({
        selection,
        successByScenario: r.scenarios.map((s, i) => ({
          id: s.id,
          success: serializeSignedRational(values[i]!),
        })),
        worstSuccess: serializeSignedRational(worst),
        uniformMeanSuccess: serializeSignedRational(mean),
      });
      if (
        !best ||
        cmp(worst, best.worst) > 0n ||
        (cmp(worst, best.worst) === 0n && cmp(mean, best.mean) > 0n)
      )
        best = { selection, worst, mean };
    }
    if (!best) throw new Error('Robust adaptive policy population invariant');
    return {
      status: 'certified-optimal-finite-scenario-robust-adaptive-deadline' as const,
      scope,
      certificate: {
        reachableStates: queue,
        decisionCells: cells,
        scenarioProofs: scenarios,
        rows,
        selectedAlternativeIndices: best.selection,
        maximumWorstScenarioSuccess: serializeSignedRational(best.worst),
        selectedUniformMeanSuccess: serializeSignedRational(best.mean),
        minimumSuccessEstablishedInEveryDeclaredScenario: cmp(best.worst, threshold) >= 0n,
        completeDeterministicLookupOptimalityEstablished: true as const,
        continuousOrHistoryDependentUncertaintyGuaranteeEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'robust-adaptive-integer-budget-withheld' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
