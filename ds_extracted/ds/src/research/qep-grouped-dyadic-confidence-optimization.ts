import { optimizeQepShotBudget, type QepShotBudgetRequest } from './qep-shot-budget.js';
import { verifyQepShotBudget } from './qep-shot-budget-replay.js';
import {
  verifyQepQubitwiseMeasurementGroups,
  type QepQubitwiseMeasurementGroupsReport,
} from './qep-qubitwise-measurement-groups-replay.js';
import type { QepQubitwiseMeasurementGroupsRequest } from './qep-qubitwise-measurement-groups.js';
export interface QepGroupedDyadicConfidenceOptimizationRequest {
  readonly groupsRequest: QepQubitwiseMeasurementGroupsRequest;
  readonly groupsProof: QepQubitwiseMeasurementGroupsReport;
  readonly shotTemplate: Omit<QepShotBudgetRequest, 'parameterCount'>;
  readonly maximumDyadicExponent: number;
  readonly maximumShotSearchWork: number;
  readonly maximumComparisonsPerShotProof: number;
  readonly maximumDpTransitions: number;
}
export interface QepGroupedDyadicChoice {
  readonly exponent: number;
  readonly failureUnits: number;
  readonly plusShots: number;
  readonly minusShots: number;
  readonly weightedCost: string;
}
interface State {
  readonly failureUnits: number;
  readonly cost: bigint;
  readonly copies: number;
  readonly choices: readonly QepGroupedDyadicChoice[];
}
/** Optimize the complete bounded dyadic failure allocation across
 * independent product-basis groups. Exact integer failure units at the
 * common dyadic denominator enforce the union budget. The optimum is
 * conditional on these exponents and certified endpoint shot bounds. */
export function certifyQepGroupedDyadicConfidenceOptimization(
  input: QepGroupedDyadicConfidenceOptimizationRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-QEP-optimal-bounded-dyadic-confidence-allocation' as const,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.maximumDyadicExponent, 1, 19) ||
    !safe(r.maximumShotSearchWork, 1, 50000000) ||
    !safe(r.maximumComparisonsPerShotProof, 1, 50000000) ||
    !safe(r.maximumDpTransitions, 1, 10000000)
  )
    throw new RangeError('Invalid dyadic confidence optimization cap');
  const v = verifyQepQubitwiseMeasurementGroups(r.groupsRequest, r.groupsProof);
  if (!v.certificate)
    return {
      status: 'QEP-dyadic-allocation-group-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const groups = v.certificate.groups,
    K = r.maximumDyadicExponent,
    den = 2 ** K,
    delta = r.shotTemplate.confidenceFailure;
  if (
    !safe(delta.numerator, 1, 1000000) ||
    !safe(delta.denominator, 1, 1000000) ||
    delta.numerator >= delta.denominator ||
    !safe(r.shotTemplate.maxShotsPerEndpoint, 1, 1000000)
  )
    throw new RangeError('Invalid dyadic confidence budget');
  const capacity = Number((BigInt(delta.numerator) * BigInt(den)) / BigInt(delta.denominator)),
    menus = [];
  let shotSearchWork = 0,
    transitions = 0;
  for (const g of groups) {
    const options: QepGroupedDyadicChoice[] = [],
      proofRows = [];
    for (let k = 1; k <= K; k++) {
      const failureNumerator = 2 * g.termIds.length,
        denominator = 2 ** k;
      if (failureNumerator >= denominator) continue;
      const failureUnits = failureNumerator * 2 ** (K - k);
      if (failureUnits > capacity) continue;
      shotSearchWork += r.shotTemplate.maxShotsPerEndpoint;
      if (shotSearchWork > r.maximumShotSearchWork)
        return {
          status: 'QEP-dyadic-allocation-shot-work-cap-withheld' as const,
          scope,
          certificate: null,
        };
      const request = {
          ...r.shotTemplate,
          parameterCount: g.termIds.length,
          confidenceFailure: { numerator: failureNumerator, denominator },
        },
        proof = optimizeQepShotBudget(request),
        replay = verifyQepShotBudget(
          { budget: request, maximumComparisons: r.maximumComparisonsPerShotProof },
          proof,
        );
      if (
        replay.status !== 'verified-QEP-minimum-weighted-shot-cost' &&
        replay.status !== 'verified-QEP-shot-cap-infeasible'
      )
        return {
          status: 'QEP-dyadic-allocation-shot-replay-withheld' as const,
          scope,
          certificate: null,
        };
      proofRows.push({ exponent: k, proof, replay });
      if (proof.status === 'certified-minimum-weighted-cost')
        options.push({
          exponent: k,
          failureUnits,
          plusShots: proof.plusShots,
          minusShots: proof.minusShots,
          weightedCost: proof.weightedShotCost,
        });
    }
    menus.push({ productBasis: g.productBasis, termIds: g.termIds, options, proofRows });
  }
  const compare = (a: State, b: State) => {
    if (a.cost !== b.cost) return a.cost < b.cost ? -1 : 1;
    if (a.copies !== b.copies) return a.copies - b.copies;
    for (let i = 0; i < a.choices.length; i++)
      if (a.choices[i]!.exponent !== b.choices[i]!.exponent)
        return a.choices[i]!.exponent - b.choices[i]!.exponent;
    return a.failureUnits - b.failureUnits;
  };
  let frontier = new Map<number, State>([
    [0, { failureUnits: 0, cost: 0n, copies: 0, choices: [] }],
  ]);
  for (const menu of menus) {
    const next = new Map<number, State>();
    for (const current of frontier.values())
      for (const option of menu.options) {
        if (++transitions > r.maximumDpTransitions)
          return {
            status: 'QEP-dyadic-allocation-DP-cap-withheld' as const,
            scope,
            certificate: null,
          };
        const failureUnits = current.failureUnits + option.failureUnits;
        if (failureUnits > capacity) continue;
        const updated = {
            failureUnits,
            cost: current.cost + BigInt(option.weightedCost),
            copies: current.copies + option.plusShots + option.minusShots,
            choices: [...current.choices, option],
          },
          old = next.get(failureUnits);
        if (old === undefined || compare(updated, old) < 0) next.set(failureUnits, updated);
      }
    frontier = next;
  }
  const best = [...frontier.values()].sort(compare)[0] ?? null;
  return {
    status: 'certified-QEP-bounded-dyadic-confidence-optimization' as const,
    scope,
    certificate: {
      failureUnitDenominator: den,
      maximumFailureUnits: capacity,
      menus,
      selected: best
        ? {
            ...best,
            cost: best.cost.toString(),
            totalInteractionApplications: best.copies * r.shotTemplate.rounds,
          }
        : null,
      shotSearchWork,
      dpTransitions: transitions,
      independentGroupsReplay: v,
      completeDeclaredExponentFamily: true as const,
      globallyOptimalRealConfidenceAllocationEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
