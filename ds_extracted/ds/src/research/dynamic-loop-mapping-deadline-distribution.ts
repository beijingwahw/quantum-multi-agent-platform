import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  evaluateDynamicLoopMappingReward,
  type DynamicLoopMappingRewardRequest,
} from './dynamic-loop-mapping-reward.js';
export interface DynamicLoopMappingDeadlineDistributionRequest {
  readonly model: DynamicLoopMappingRewardRequest;
  readonly maximumIterations: number;
  readonly maximumSwaps: number;
  readonly maxActiveStates: number;
  readonly maxOutcomeTransitions: number;
}
/** Exact joint deadline/SWAP-budget exit distribution in the declared
 * stationary finite-repair model. Verify physical repair paths including
 * zero-mass outcomes, propagate all within-budget state/cost mass, and
 * distinguish overflow from unfinished mass. Nontermination is compatible
 * with a finite-horizon certificate, not with a finite expectation claim. */
export function certifyDynamicLoopMappingDeadlineDistribution(
  input: DynamicLoopMappingDeadlineDistributionRequest,
) {
  const r = structuredClone(input),
    m = r.model,
    b = m.maxRationalBits,
    A = boundedComplexRational(b),
    scope = 'exact-finite-dynamic-layout-loop-deadline-swap-distribution' as const,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.maximumIterations, 1, 128) ||
    !safe(r.maximumSwaps, 0, 100000) ||
    !safe(r.maxActiveStates, 1, 100000) ||
    !safe(r.maxOutcomeTransitions, 1, 2_000_000)
  )
    throw new RangeError('Invalid bounded dynamic loop deadline distribution');
  const f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    zero = A.f(0n),
    ser = serializeSignedRational;
  try {
    const verified = evaluateDynamicLoopMappingReward(m),
      ids = new Map(m.representatives.map((x, i) => [x.id, i]));
    type Active = { state: number; swaps: number; mass: SignedRational };
    const initial = new Map<string, Active>(),
      key = (i: number, swaps: number) => i + ':' + swaps;
    for (const x of m.initial) {
      const mass = f(x.probability),
        state = ids.get(x.representativeId)!;
      if (mass.n !== 0n) initial.set(key(state, 0), { state, swaps: 0, mass });
    }
    if (initial.size > r.maxActiveStates)
      return {
        status: 'dynamic-loop-deadline-state-budget-withheld' as const,
        scope,
        certificate: null,
      };
    let active = initial,
      overflow = zero,
      success = zero,
      transitions = 0,
      peak = active.size;
    const rows: Array<{
        iteration: number;
        swaps: number;
        mass: { numerator: string; denominator: string };
      }> = [],
      stepRows = [];
    for (let t = 1; t <= r.maximumIterations; t++) {
      const next = new Map<string, Active>(),
        exits = new Map<number, SignedRational>();
      let stepOverflow = zero;
      for (const state of active.values()) {
        const rep = m.representatives[state.state]!;
        for (const o of rep.outcomes) {
          if (transitions === r.maxOutcomeTransitions)
            return {
              status: 'dynamic-loop-deadline-transition-budget-withheld' as const,
              scope,
              certificate: null,
            };
          transitions++;
          const mass = A.mul(state.mass, f(o.probability));
          if (mass.n === 0n) continue;
          const swaps = state.swaps + rep.bodySwaps + o.repair.length;
          if (swaps > r.maximumSwaps) {
            stepOverflow = A.add(stepOverflow, mass);
            continue;
          }
          if (o.nextRepresentativeId === null) {
            exits.set(swaps, A.add(exits.get(swaps) ?? zero, mass));
            continue;
          }
          const i = ids.get(o.nextRepresentativeId)!,
            k = key(i, swaps),
            old = next.get(k);
          if (!old && next.size === r.maxActiveStates)
            return {
              status: 'dynamic-loop-deadline-state-budget-withheld' as const,
              scope,
              certificate: null,
            };
          next.set(k, { state: i, swaps, mass: A.add(old?.mass ?? zero, mass) });
        }
      }
      let stepSuccess = zero;
      for (const [swaps, mass] of [...exits].sort((a, b) => a[0] - b[0])) {
        rows.push({ iteration: t, swaps, mass: ser(mass) });
        stepSuccess = A.add(stepSuccess, mass);
      }
      success = A.add(success, stepSuccess);
      overflow = A.add(overflow, stepOverflow);
      active = next;
      peak = Math.max(peak, active.size);
      stepRows.push({
        iteration: t,
        exitWithinBudget: ser(stepSuccess),
        newOverflow: ser(stepOverflow),
        activeWithinBudget: ser([...active.values()].reduce((s, x) => A.add(s, x.mass), zero)),
      });
    }
    const unfinished = [...active.values()].reduce((s, x) => A.add(s, x.mass), zero),
      total = A.add(A.add(success, overflow), unfinished);
    if (total.n !== total.d) throw new Error('Finite dynamic loop mass conservation invariant');
    return {
      status: 'certified-dynamic-loop-deadline-swap-distribution' as const,
      scope,
      certificate: {
        verifiedModel: verified,
        exitHistogram: rows,
        iterationMassLedger: stepRows,
        exitWithinDeadlineAndSwapBudget: ser(success),
        overflowSwapBudget: ser(overflow),
        unfinishedWithinSwapBudget: ser(unfinished),
        outcomeTransitions: transitions,
        peakActiveStates: peak,
        globalAbsorptionEstablished: verified.status === 'exact-absorbing-reward',
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'dynamic-loop-deadline-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
