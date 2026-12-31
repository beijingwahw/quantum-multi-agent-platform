export interface CategoricalMappingRobustPredictionRequest {
  readonly denominator: number;
  readonly outcomes: ReadonlyArray<{
    readonly id: string;
    readonly lowerNumerator: number;
    readonly upperNumerator: number;
  }>;
  readonly alternatives: ReadonlyArray<{
    readonly id: string;
    readonly actualOutcomeCosts: readonly number[];
  }>;
}
export interface CategoricalMappingWorstWitness {
  readonly masses: readonly number[];
  readonly numerator: string;
}
/** Exact extrema of a declared probability box intersected with the simplex.
 * Masses are integer units of a common denominator. Both the continuous
 * region and integer population have an integral maximizer because all
 * capacities are integral. No probability independence or calibration claim. */
export function certifyCategoricalMappingRobustPrediction(
  input: CategoricalMappingRobustPredictionRequest,
) {
  const r = structuredClone(input),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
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
    throw new RangeError('Invalid bounded categorical mapping prediction box');
  const lower = r.outcomes.map((o) => o.lowerNumerator),
    upper = r.outcomes.map((o) => o.upperNumerator);
  const minimum = lower.reduce((a, b) => a + b, 0),
    maximum = upper.reduce((a, b) => a + b, 0);
  if (minimum > r.denominator || maximum < r.denominator)
    throw new RangeError('Infeasible categorical probability simplex box');
  const sorted = [...r.alternatives].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const witness = (coeff: readonly number[]): CategoricalMappingWorstWitness => {
    const masses = [...lower],
      order = coeff.map((_, i) => i).sort((a, b) => coeff[b]! - coeff[a]! || a - b);
    let remaining = r.denominator - minimum;
    for (const i of order) {
      const amount = Math.min(remaining, upper[i]! - masses[i]!);
      masses[i] = masses[i]! + amount;
      remaining -= amount;
    }
    if (remaining !== 0) throw new Error('Probability simplex allocation invariant');
    return {
      masses,
      numerator: String(masses.reduce((a, m, i) => a + BigInt(m) * BigInt(coeff[i]!), 0n)),
    };
  };
  const rows = sorted.map((a) => {
    const worstCost = witness(a.actualOutcomeCosts);
    const regretByChallenger = sorted.map((b) => ({
      challengerId: b.id,
      witness: witness(a.actualOutcomeCosts.map((v, i) => v - b.actualOutcomeCosts[i]!)),
    }));
    const worstRegret = regretByChallenger.reduce((best, x) =>
      BigInt(x.witness.numerator) > BigInt(best.witness.numerator) ? x : best,
    );
    return { id: a.id, worstCost, regretByChallenger, worstRegret };
  });
  const minimax = (key: (row: (typeof rows)[number]) => bigint) =>
    rows.reduce((a, b) => (key(b) < key(a) ? b : a)).id;
  return {
    denominator: r.denominator,
    outcomeIds: r.outcomes.map((x) => x.id),
    alternatives: rows,
    minimaxCostId: minimax((x) => BigInt(x.worstCost.numerator)),
    minimaxRegretId: minimax((x) => BigInt(x.worstRegret.witness.numerator)),
    scope: 'declared-categorical-probability-box-not-measurement-calibration' as const,
    hardwareExecuted: false as const,
  };
}
