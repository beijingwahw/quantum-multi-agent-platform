import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
import { evaluateDynamicLoopMappingReward } from './dynamic-loop-mapping-reward.js';
import type {
  DynamicLoopMappingDeadlineDistributionRequest,
  certifyDynamicLoopMappingDeadlineDistribution,
} from './dynamic-loop-mapping-deadline-distribution.js';
export type DynamicLoopMappingDeadlineDistributionReport = ReturnType<
  typeof certifyDynamicLoopMappingDeadlineDistribution
>;
/** Independently replay finite reward distribution with cost-indexed state
 * vectors and a grouped probability transition kernel. Recount raw
 * outcome expansions, including zero-mass branches, verify stationary
 * model and disjoint finite exit/overflow/unfinished probability masses. */
export function verifyDynamicLoopMappingDeadlineDistribution(
  input: DynamicLoopMappingDeadlineDistributionRequest,
  claimed: DynamicLoopMappingDeadlineDistributionReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    m = r.model,
    b = m.maxRationalBits,
    A = boundedComplexRational(b),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !safe(r.maximumIterations, 1, 128) ||
    !safe(r.maximumSwaps, 0, 100000) ||
    !safe(r.maxActiveStates, 1, 100000) ||
    !safe(r.maxOutcomeTransitions, 1, 2_000_000)
  )
    throw new RangeError('Invalid bounded dynamic loop deadline replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    ser = serializeSignedRational,
    zero = A.f(0n),
    n = m.representatives.length,
    f = (x: { numerator: string; denominator: string }) => {
      const q = parseExactProbabilityFraction(x.numerator, x.denominator, b);
      return A.f(q.p, q.q);
    };
  try {
    const verified = evaluateDynamicLoopMappingReward(m),
      ids = new Map(m.representatives.map((x, i) => [x.id, i]));
    if (
      JSON.stringify(c.verifiedModel) !== JSON.stringify(verified) ||
      c.iterationMassLedger.length !== r.maximumIterations
    )
      return mismatch('declared mapping repair model certificate differs');
    const kernels = m.representatives.map((rep) => {
      const grouped = new Map<
        string,
        { state: number | null; swaps: number; mass: SignedRational }
      >();
      for (const x of rep.outcomes) {
        const state = x.nextRepresentativeId === null ? null : ids.get(x.nextRepresentativeId)!,
          swaps = x.repair.length + rep.bodySwaps,
          key = JSON.stringify([state, swaps]),
          old = grouped.get(key);
        grouped.set(key, { state, swaps, mass: A.add(old?.mass ?? zero, f(x.probability)) });
      }
      return [...grouped.values()];
    });
    let active = new Map<number, SignedRational[]>();
    const initial = Array.from({ length: n }, () => zero);
    for (const x of m.initial) initial[ids.get(x.representativeId)!] = f(x.probability);
    active.set(0, initial);
    let peak = initial.filter((x) => x.n !== 0n).length,
      raw = 0,
      success = zero,
      overflow = zero,
      at = 0;
    if (peak > r.maxActiveStates) return mismatch('initial active population cap exceeded');
    for (let t = 1; t <= r.maximumIterations; t++) {
      const next = new Map<number, SignedRational[]>(),
        exits = new Map<number, SignedRational>();
      let lost = zero,
        won = zero,
        nextCount = 0;
      for (const [cost, states] of active)
        for (const [i, mass] of states.entries()) {
          if (mass.n === 0n) continue;
          raw += m.representatives[i]!.outcomes.length;
          if (raw > r.maxOutcomeTransitions) return mismatch('raw outcome budget exceeded');
          for (const step of kernels[i]!) {
            const weight = A.mul(mass, step.mass);
            if (weight.n === 0n) continue;
            const swaps = cost + step.swaps;
            if (swaps > r.maximumSwaps) lost = A.add(lost, weight);
            else if (step.state === null) exits.set(swaps, A.add(exits.get(swaps) ?? zero, weight));
            else {
              const vector = next.get(swaps) ?? Array.from({ length: n }, () => zero);
              if (vector[step.state]!.n === 0n) {
                nextCount++;
                if (nextCount > r.maxActiveStates) return mismatch('active state cap exceeded');
              }
              vector[step.state] = A.add(vector[step.state]!, weight);
              next.set(swaps, vector);
            }
          }
        }
      for (const [swaps, mass] of [...exits].sort((a, b) => a[0] - b[0])) {
        won = A.add(won, mass);
        if (
          JSON.stringify(c.exitHistogram[at++]) !==
          JSON.stringify({ iteration: t, swaps, mass: ser(mass) })
        )
          return mismatch('exit histogram mass differs');
      }
      active = next;
      peak = Math.max(peak, nextCount);
      success = A.add(success, won);
      overflow = A.add(overflow, lost);
      const remaining = [...active.values()].reduce(
        (s, x) => A.add(s, x.reduce(A.add, zero)),
        zero,
      );
      if (
        JSON.stringify(c.iterationMassLedger[t - 1]) !==
        JSON.stringify({
          iteration: t,
          exitWithinBudget: ser(won),
          newOverflow: ser(lost),
          activeWithinBudget: ser(remaining),
        })
      )
        return mismatch('finite horizon mass ledger differs');
    }
    const unfinished = [...active.values()].reduce((s, x) => A.add(s, x.reduce(A.add, zero)), zero),
      total = A.add(A.add(success, overflow), unfinished);
    if (
      at !== c.exitHistogram.length ||
      total.n !== total.d ||
      JSON.stringify([
        c.exitWithinDeadlineAndSwapBudget,
        c.overflowSwapBudget,
        c.unfinishedWithinSwapBudget,
        c.outcomeTransitions,
        c.peakActiveStates,
        c.globalAbsorptionEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          ser(success),
          ser(overflow),
          ser(unfinished),
          raw,
          peak,
          verified.status === 'exact-absorbing-reward',
          false,
        ])
    )
      return mismatch('joint finite probabilities or scope differs');
    return {
      status: 'verified-dynamic-loop-deadline-swap-distribution' as const,
      certificate: {
        exitWithinDeadlineAndSwapBudget: ser(success),
        overflowSwapBudget: ser(overflow),
        unfinishedWithinSwapBudget: ser(unfinished),
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'dynamic-loop-deadline-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
