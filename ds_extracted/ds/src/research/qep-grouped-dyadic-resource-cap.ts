import {
  verifyQepGroupedDyadicConfidenceOptimization,
  type QepGroupedDyadicConfidenceOptimizationReport,
} from './qep-grouped-dyadic-confidence-optimization-replay.js';
import type { QepGroupedDyadicConfidenceOptimizationRequest } from './qep-grouped-dyadic-confidence-optimization.js';
export interface QepGroupedDyadicResourceCapRequest {
  readonly allocationRequest: QepGroupedDyadicConfidenceOptimizationRequest;
  readonly allocationProof: QepGroupedDyadicConfidenceOptimizationReport;
  readonly maximumTotalMeasuredCopies: number;
  readonly maximumTotalInteractionApplications: number;
  readonly maximumCapTransitions: number;
}
/** Complete bounded dyadic allocation under simultaneous union-failure,
 * measured copy, and interaction caps. Preserve distinct copy counts in
 * DP state even when another state is cheaper at the same failure units. */
export function certifyQepGroupedDyadicResourceCap(input: QepGroupedDyadicResourceCapRequest) {
  const r = structuredClone(input),
    scope = 'finite-QEP-dyadic-allocation-with-copy-interaction-caps' as const,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.maximumTotalMeasuredCopies, 1, 1000000000) ||
    !safe(r.maximumTotalInteractionApplications, 1, 1000000000) ||
    !safe(r.maximumCapTransitions, 1, 10000000)
  )
    throw new RangeError('Invalid dyadic allocation resource cap');
  const v = verifyQepGroupedDyadicConfidenceOptimization(r.allocationRequest, r.allocationProof),
    p = r.allocationProof.certificate;
  if (!v.certificate || !p)
    return { status: 'QEP-dyadic-resource-menu-proof-withheld' as const, scope, certificate: null };
  type Choice = (typeof p.menus)[number]['options'][number];
  type State = { failureUnits: number; copies: number; cost: bigint; choices: Choice[] };
  const rounds = r.allocationRequest.shotTemplate.rounds,
    capacity = p.maximumFailureUnits,
    compare = (a: State, b: State) => {
      if (a.cost !== b.cost) return a.cost < b.cost ? -1 : 1;
      if (a.copies !== b.copies) return a.copies - b.copies;
      for (let i = 0; i < a.choices.length; i++)
        if (a.choices[i]!.exponent !== b.choices[i]!.exponent)
          return a.choices[i]!.exponent - b.choices[i]!.exponent;
      return a.failureUnits - b.failureUnits;
    };
  let frontier = new Map<string, State>([
      ['0:0', { failureUnits: 0, copies: 0, cost: 0n, choices: [] }],
    ]),
    transitions = 0;
  for (const menu of p.menus) {
    const next = new Map<string, State>();
    for (const state of frontier.values())
      for (const option of menu.options) {
        if (++transitions > r.maximumCapTransitions)
          return {
            status: 'QEP-dyadic-resource-DP-cap-withheld' as const,
            scope,
            certificate: null,
          };
        const failureUnits = state.failureUnits + option.failureUnits,
          copies = state.copies + option.plusShots + option.minusShots;
        if (
          failureUnits > capacity ||
          copies > r.maximumTotalMeasuredCopies ||
          copies * rounds > r.maximumTotalInteractionApplications
        )
          continue;
        const x = {
            failureUnits,
            copies,
            cost: state.cost + BigInt(option.weightedCost),
            choices: [...state.choices, option],
          },
          key = failureUnits + ':' + copies,
          old = next.get(key);
        if (!old || compare(x, old) < 0) next.set(key, x);
      }
    frontier = next;
  }
  const best = [...frontier.values()].sort(compare)[0] ?? null;
  return {
    status: 'certified-QEP-dyadic-resource-capped-allocation' as const,
    scope,
    certificate: {
      selected: best
        ? {
            ...best,
            cost: best.cost.toString(),
            totalInteractionApplications: best.copies * rounds,
          }
        : null,
      completeDeclaredFeasibleAllocationSearch: true as const,
      transitions,
      independentAllocationMenuReplay: v,
      globallyOptimalRealConfidenceAllocationEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
