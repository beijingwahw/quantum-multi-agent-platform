import type {
  CategoricalMappingRobustPredictionRequest,
  CategoricalMappingWorstWitness,
  certifyCategoricalMappingRobustPrediction,
} from './categorical-mapping-robust-prediction.js';
export type CategoricalMappingRobustPredictionReport = ReturnType<
  typeof certifyCategoricalMappingRobustPrediction
>;
/** Verify each exact worst expectation/regret witness by feasibility and
 * pairwise donor/receiver exchange optimality, independently of filling
 * sorted coefficients. A feasible mass vector without an improving exchange
 * is globally optimal on the box-constrained probability simplex. */
export function verifyCategoricalMappingRobustPrediction(
  input: CategoricalMappingRobustPredictionRequest,
  claimed: CategoricalMappingRobustPredictionReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (
    !safe(r.denominator, 1, 1000000) ||
    !safe(r.outcomes.length, 2, 32) ||
    !safe(r.alternatives.length, 1, 32) ||
    new Set(r.outcomes.map((x) => x.id)).size !== r.outcomes.length ||
    new Set(r.alternatives.map((x) => x.id)).size !== r.alternatives.length ||
    r.outcomes.some(
      (o) =>
        !o.id ||
        !safe(o.lowerNumerator, 0, r.denominator) ||
        !safe(o.upperNumerator, o.lowerNumerator, r.denominator),
    ) ||
    r.alternatives.some(
      (a) =>
        !a.id ||
        a.actualOutcomeCosts.length !== r.outcomes.length ||
        a.actualOutcomeCosts.some((c) => !safe(c, 0, 1000000)),
    )
  )
    throw new RangeError('Invalid bounded categorical mapping replay box');
  if (
    r.outcomes.reduce((s, x) => s + x.lowerNumerator, 0) > r.denominator ||
    r.outcomes.reduce((s, x) => s + x.upperNumerator, 0) < r.denominator
  )
    throw new RangeError('Infeasible categorical replay simplex box');
  if (
    p.denominator !== r.denominator ||
    JSON.stringify(p.outcomeIds) !== JSON.stringify(r.outcomes.map((x) => x.id)) ||
    p.alternatives.length !== r.alternatives.length ||
    !Object.is(p.scope, 'declared-categorical-probability-box-not-measurement-calibration') ||
    !Object.is(p.hardwareExecuted, false)
  )
    return mismatch('original categorical scope or population differs');
  const verify = (w: CategoricalMappingWorstWitness, coeff: readonly number[]) => {
    const masses = w.masses;
    if (
      masses.length !== r.outcomes.length ||
      masses.some(
        (x, i) => !safe(x, r.outcomes[i]!.lowerNumerator, r.outcomes[i]!.upperNumerator),
      ) ||
      masses.reduce((s, x) => s + x, 0) !== r.denominator ||
      w.numerator !== String(masses.reduce((s, m, i) => s + BigInt(m) * BigInt(coeff[i]!), 0n))
    )
      return false;
    for (const [i, x] of masses.entries())
      if (x > r.outcomes[i]!.lowerNumerator)
        for (const [j, y] of masses.entries())
          if (y < r.outcomes[j]!.upperNumerator && coeff[j]! > coeff[i]!) return false;
    return true;
  };
  const ordered = [...r.alternatives].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const verified: Array<{ id: string; cost: bigint; regret: bigint }> = [];
  for (const [i, a] of ordered.entries()) {
    const row = p.alternatives[i]!;
    if (
      row.id !== a.id ||
      !verify(row.worstCost, a.actualOutcomeCosts) ||
      row.regretByChallenger.length !== ordered.length
    )
      return mismatch('independent worst cost or challenger population differs');
    let top = row.regretByChallenger[0]!;
    for (const [j, b] of ordered.entries()) {
      const pair = row.regretByChallenger[j]!;
      if (
        pair.challengerId !== b.id ||
        !verify(
          pair.witness,
          a.actualOutcomeCosts.map((v, k) => v - b.actualOutcomeCosts[k]!),
        )
      )
        return mismatch('independent pairwise regret witness differs');
      if (BigInt(pair.witness.numerator) > BigInt(top.witness.numerator)) top = pair;
    }
    if (JSON.stringify(top) !== JSON.stringify(row.worstRegret))
      return mismatch('declared worst-regret choice differs from complete challengers');
    verified.push({
      id: a.id,
      cost: BigInt(row.worstCost.numerator),
      regret: BigInt(top.witness.numerator),
    });
  }
  const cost = verified.reduce((a, b) => (b.cost < a.cost ? b : a)),
    regret = verified.reduce((a, b) => (b.regret < a.regret ? b : a));
  if (p.minimaxCostId !== cost.id || p.minimaxRegretId !== regret.id)
    return mismatch('independent robust categorical minimax choice differs');
  return {
    status: 'verified-categorical-mapping-robust-prediction' as const,
    certificate: {
      denominator: r.denominator,
      minimaxCostId: cost.id,
      minimaxRegretId: regret.id,
      worstCostNumerator: String(cost.cost),
      worstRegretNumerator: String(regret.regret),
      hardwareExecuted: false as const,
    },
  };
}
