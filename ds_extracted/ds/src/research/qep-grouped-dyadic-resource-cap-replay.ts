import { verifyQepGroupedDyadicConfidenceOptimization } from './qep-grouped-dyadic-confidence-optimization-replay.js';
import type {
  QepGroupedDyadicResourceCapRequest,
  certifyQepGroupedDyadicResourceCap,
} from './qep-grouped-dyadic-resource-cap.js';
export type QepGroupedDyadicResourceCapReport = ReturnType<
  typeof certifyQepGroupedDyadicResourceCap
>;
class Cap extends Error {}
/** Independently enumerate the finite exponent product under both
 * resource caps instead of failure/copy dynamic-programming states. */
export function verifyQepGroupedDyadicResourceCap(
  input: QepGroupedDyadicResourceCapRequest,
  claimed: QepGroupedDyadicResourceCapReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.maximumTotalMeasuredCopies, 1, 1000000000) ||
    !safe(r.maximumTotalInteractionApplications, 1, 1000000000) ||
    !safe(r.maximumCapTransitions, 1, 10000000)
  )
    throw new RangeError('Invalid capped dyadic allocation replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    v = verifyQepGroupedDyadicConfidenceOptimization(r.allocationRequest, r.allocationProof),
    menu = r.allocationProof.certificate;
  if (!v.certificate || !menu) return mismatch('dyadic menu proof withheld');
  if (
    !Number.isSafeInteger(c.transitions) ||
    c.transitions < 0 ||
    c.transitions > r.maximumCapTransitions
  )
    return mismatch('declared DP transition cap exceeded');
  type Choice = (typeof menu.menus)[number]['options'][number];
  type State = { failureUnits: number; copies: number; cost: bigint; choices: Choice[] };
  let nodes = 0;
  const winner: { value: State | null } = { value: null },
    rounds = r.allocationRequest.shotTemplate.rounds;
  const compare = (a: State, b: State) => {
    if (a.cost !== b.cost) return a.cost < b.cost ? -1 : 1;
    if (a.copies !== b.copies) return a.copies - b.copies;
    for (let i = 0; i < a.choices.length; i++) {
      const d = a.choices[i]!.exponent - b.choices[i]!.exponent;
      if (d) return d;
    }
    return a.failureUnits - b.failureUnits;
  };
  function search(i: number, state: State) {
    if (++nodes > r.maximumCapTransitions) throw new Cap();
    if (
      state.failureUnits > menu!.maximumFailureUnits ||
      state.copies > r.maximumTotalMeasuredCopies ||
      state.copies * rounds > r.maximumTotalInteractionApplications
    )
      return;
    if (i === menu!.menus.length) {
      if (winner.value === null || compare(state, winner.value) < 0) winner.value = state;
      return;
    }
    for (const option of menu!.menus[i]!.options)
      search(i + 1, {
        failureUnits: state.failureUnits + option.failureUnits,
        copies: state.copies + option.plusShots + option.minusShots,
        cost: state.cost + BigInt(option.weightedCost),
        choices: [...state.choices, option],
      });
  }
  try {
    search(0, { failureUnits: 0, copies: 0, cost: 0n, choices: [] });
  } catch (e) {
    if (e instanceof Cap)
      return {
        status: 'QEP-dyadic-resource-independent-search-cap-withheld' as const,
        certificate: null,
      };
    throw e;
  }
  const best = winner.value,
    selected = best
      ? { ...best, cost: best.cost.toString(), totalInteractionApplications: best.copies * rounds }
      : null;
  if (
    !Object.is(p.status, 'certified-QEP-dyadic-resource-capped-allocation') ||
    !Object.is(p.scope, 'finite-QEP-dyadic-allocation-with-copy-interaction-caps') ||
    JSON.stringify([
      c.selected,
      c.completeDeclaredFeasibleAllocationSearch,
      c.independentAllocationMenuReplay,
      c.globallyOptimalRealConfidenceAllocationEstablished,
      c.hardwareExecuted,
    ]) !== JSON.stringify([selected, true, v, false, false])
  )
    return mismatch('capped allocation optimum or completeness differs');
  return {
    status: 'verified-QEP-dyadic-resource-capped-allocation' as const,
    certificate: { selected, independentSearchNodes: nodes, hardwareExecuted: false as const },
  };
}
