import { verifyQepQubitwiseMeasurementGroups } from './qep-qubitwise-measurement-groups-replay.js';
import { verifyQepShotBudget } from './qep-shot-budget-replay.js';
import type {
  QepGroupedDyadicConfidenceOptimizationRequest,
  certifyQepGroupedDyadicConfidenceOptimization,
} from './qep-grouped-dyadic-confidence-optimization.js';
export type QepGroupedDyadicConfidenceOptimizationReport = ReturnType<
  typeof certifyQepGroupedDyadicConfidenceOptimization
>;
class Cap extends Error {}
/** Independently verify every bounded exponent menu and enumerate all
 * cross-group choices by recursive complete search instead of DP.
 * Explicit replay work cap can withhold the independent certificate. */
export function verifyQepGroupedDyadicConfidenceOptimization(
  input: QepGroupedDyadicConfidenceOptimizationRequest,
  claimed: QepGroupedDyadicConfidenceOptimizationReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.maximumDyadicExponent, 1, 19) ||
    !safe(r.maximumShotSearchWork, 1, 50000000) ||
    !safe(r.maximumComparisonsPerShotProof, 1, 50000000) ||
    !safe(r.maximumDpTransitions, 1, 10000000)
  )
    throw new RangeError('Invalid QEP dyadic replay cap');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    v = verifyQepQubitwiseMeasurementGroups(r.groupsRequest, r.groupsProof);
  if (v.certificate?.groups.length !== c.menus.length)
    return mismatch('incomplete measurement groups');
  const K = r.maximumDyadicExponent,
    den = 2 ** K,
    delta = r.shotTemplate.confidenceFailure;
  if (
    !safe(delta.numerator, 1, 1000000) ||
    !safe(delta.denominator, 1, 1000000) ||
    delta.numerator >= delta.denominator ||
    !safe(r.shotTemplate.maxShotsPerEndpoint, 1, 1000000)
  )
    throw new RangeError('Invalid QEP confidence ratio');
  const capacity = Number((BigInt(delta.numerator) * BigInt(den)) / BigInt(delta.denominator));
  let work = 0;
  for (const [i, g] of v.certificate.groups.entries()) {
    const menu = c.menus[i]!;
    if (
      menu.productBasis !== g.productBasis ||
      JSON.stringify(menu.termIds) !== JSON.stringify(g.termIds)
    )
      return mismatch('menu context differs');
    const expected = [];
    let row = 0;
    for (let exponent = 1; exponent <= K; exponent++) {
      const numerator = 2 * g.termIds.length,
        denominator = 2 ** exponent,
        units = numerator * 2 ** (K - exponent);
      if (numerator >= denominator || units > capacity) continue;
      work += r.shotTemplate.maxShotsPerEndpoint;
      if (work > r.maximumShotSearchWork) return mismatch('shot-search cap exceeded');
      const proof = menu.proofRows[row++];
      if (proof?.exponent !== exponent) return mismatch('missing exponent proof');
      const request = {
          ...r.shotTemplate,
          parameterCount: g.termIds.length,
          confidenceFailure: { numerator, denominator },
        },
        replay = verifyQepShotBudget(
          { budget: request, maximumComparisons: r.maximumComparisonsPerShotProof },
          proof.proof,
        );
      if (JSON.stringify(replay) !== JSON.stringify(proof.replay))
        return mismatch('endpoint shot replay differs');
      if (replay.status === 'verified-QEP-minimum-weighted-shot-cost')
        expected.push({
          exponent,
          failureUnits: units,
          plusShots: replay.certificate.plusShots,
          minusShots: replay.certificate.minusShots,
          weightedCost: replay.certificate.weightedShotCost,
        });
      else if (replay.status !== 'verified-QEP-shot-cap-infeasible')
        return mismatch('unverified exponent menu member');
    }
    if (row !== menu.proofRows.length || JSON.stringify(expected) !== JSON.stringify(menu.options))
      return mismatch('complete feasible exponent menu differs');
  }
  if (
    c.shotSearchWork !== work ||
    !Number.isSafeInteger(c.dpTransitions) ||
    c.dpTransitions < 0 ||
    c.dpTransitions > r.maximumDpTransitions
  )
    return mismatch('declared optimization work cap differs');
  type Choice = (typeof c.menus)[number]['options'][number];
  type State = { failureUnits: number; cost: bigint; copies: number; choices: Choice[] };
  const winner: { value: State | null } = { value: null };
  let nodes = 0;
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
    if (++nodes > r.maximumDpTransitions) throw new Cap();
    if (state.failureUnits > capacity) return;
    if (i === c.menus.length) {
      if (winner.value === null || compare(state, winner.value) < 0) winner.value = state;
      return;
    }
    for (const option of c.menus[i]!.options)
      search(i + 1, {
        failureUnits: state.failureUnits + option.failureUnits,
        cost: state.cost + BigInt(option.weightedCost),
        copies: state.copies + option.plusShots + option.minusShots,
        choices: [...state.choices, option],
      });
  }
  try {
    search(0, { failureUnits: 0, cost: 0n, copies: 0, choices: [] });
  } catch (e) {
    if (e instanceof Cap)
      return {
        status: 'QEP-dyadic-allocation-independent-search-cap-withheld' as const,
        certificate: null,
      };
    throw e;
  }
  const best = winner.value,
    selected = best
      ? {
          ...best,
          cost: best.cost.toString(),
          totalInteractionApplications: best.copies * r.shotTemplate.rounds,
        }
      : null;
  if (
    !Object.is(p.status, 'certified-QEP-bounded-dyadic-confidence-optimization') ||
    !Object.is(p.scope, 'finite-QEP-optimal-bounded-dyadic-confidence-allocation') ||
    JSON.stringify([
      c.failureUnitDenominator,
      c.maximumFailureUnits,
      c.selected,
      c.independentGroupsReplay,
      c.completeDeclaredExponentFamily,
      c.globallyOptimalRealConfidenceAllocationEstablished,
      c.hardwareExecuted,
    ]) !== JSON.stringify([den, capacity, selected, v, true, false, false])
  )
    return mismatch('complete confidence allocation optimum or scope differs');
  return {
    status: 'verified-QEP-bounded-dyadic-confidence-optimization' as const,
    certificate: { selected, independentSearchNodes: nodes, hardwareExecuted: false as const },
  };
}
