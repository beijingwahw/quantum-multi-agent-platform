export interface CommutingAugustinModel {
  /** Classical output distributions, represented by nonnegative integer row masses. */
  readonly rows: ReadonlyArray<readonly number[]>;
  readonly costs: readonly number[];
  readonly costCap: { readonly numerator: number; readonly denominator: number };
  readonly order: number;
}
export interface CommutingAugustinWitnessRequest extends CommutingAugustinModel {
  readonly inputWeights: readonly number[];
  readonly auxiliaryWeights: readonly number[];
  readonly rateNats?: number;
}
const int = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
function total(weights: readonly number[], positive: boolean) {
  if (weights.some((v) => !int(v, positive ? 1 : 0, 1_000_000)))
    throw new RangeError('Invalid bounded probability masses');
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum === 0) throw new RangeError('Empty probability row');
  return sum;
}
function prepare(model: CommutingAugustinModel) {
  const input = model.rows.length,
    output = model.rows[0]?.length ?? 0;
  const { numerator: cap, denominator: den } = model.costCap;
  if (
    !int(input, 1, 16) ||
    !int(output, 1, 16) ||
    model.rows.some((row) => row.length !== output) ||
    model.costs.length !== input ||
    model.costs.some((v) => !int(v, 0, 1_000_000)) ||
    !int(cap, 0, 1_000_000_000) ||
    !int(den, 1, 1_000_000) ||
    !Number.isFinite(model.order) ||
    model.order < 1 / 1024 ||
    model.order > 1 - 1 / 1024
  )
    throw new RangeError('Invalid bounded commuting Augustin channel');
  const costs = model.costs.map(BigInt),
    capB = BigInt(cap),
    denB = BigInt(den);
  if (!costs.some((v) => v * denB <= capB))
    throw new RangeError('Input cost constraint infeasible');
  const probabilities = model.rows.map((row) => {
    const sum = total(row, false);
    return row.map((v) => v / sum);
  });
  return { input, output, costs, capB, denB, probabilities, order: model.order };
}
type Prepared = ReturnType<typeof prepare>;
function divergence(model: Prepared, q: readonly number[]) {
  const s = model.order;
  return model.probabilities.map((row) => {
    const powered = row.map((p) => p ** s);
    const affinity = powered.reduce((sum, p, j) => sum + p * q[j]! ** (1 - s), 0);
    return {
      value: -Math.log(affinity) / (1 - s),
      gradient: powered.map((p, j) => (-p * q[j]! ** -s) / affinity),
    };
  });
}
/** For fixed auxiliary q, maximize its divergence vector over the continuous
 * simplex with one cost inequality; vertices are affordable symbols or a
 * cost-boundary mixture of two symbols straddling the budget. */
function continuousUpper(model: Prepared, values: readonly number[]) {
  let upper = -Infinity;
  for (let i = 0; i < model.input; i++) {
    const a = model.costs[i]! * model.denB;
    if (a <= model.capB) upper = Math.max(upper, values[i]!);
    if (a >= model.capB) continue;
    for (let j = 0; j < model.input; j++) {
      const b = model.costs[j]! * model.denB;
      if (b <= model.capB) continue;
      const weight = Number(model.capB - a) / Number(b - a);
      upper = Math.max(upper, (1 - weight) * values[i]! + weight * values[j]!);
    }
  }
  return upper;
}
/** Witness bounds for the commuting/classical special case of the constrained
 * Petz–Augustin capacity (arXiv:2612.46661v1, Def.2, Eq.18, Prop.1).
 * Convexity in q gives a global affine minorant of the fixed-P objective.
 * Any auxiliary q also gives an upper bound by max over the cost polytope.
 * Logs and gradients are binary64, not directed-rounding numerical proofs.
 */
export function boundCommutingAugustinCapacity(request: CommutingAugustinWitnessRequest) {
  const m = prepare(request);
  if (request.inputWeights.length !== m.input || request.auxiliaryWeights.length !== m.output)
    throw new RangeError('Augustin witness dimension mismatch');
  const pTotal = total(request.inputWeights, false),
    qTotal = total(request.auxiliaryWeights, true);
  const costNumerator = request.inputWeights.reduce((a, w, i) => a + BigInt(w) * m.costs[i]!, 0n);
  if (costNumerator * m.denB > m.capB * BigInt(pTotal))
    throw new RangeError('Input witness violates cost cap');
  const P = request.inputWeights.map((w) => w / pTotal),
    q = request.auxiliaryWeights.map((w) => w / qTotal);
  const D = divergence(m, q);
  const objective = D.reduce((sum, d, i) => sum + P[i]! * d.value, 0);
  const gradient = Array.from({ length: m.output }, (_, j) =>
    D.reduce((sum, d, i) => sum + P[i]! * d.gradient[j]!, 0),
  );
  const dot = gradient.reduce((sum, g, j) => sum + g * q[j]!, 0);
  const lower = Math.max(0, objective + Math.min(...gradient) - dot);
  const upper = Math.max(
    0,
    continuousUpper(
      m,
      D.map((d) => d.value),
    ),
  );
  if (!Number.isFinite(lower) || !Number.isFinite(upper) || lower > upper + 1e-10)
    throw new Error('Augustin gap numeric invariant');
  const rate = request.rateNats;
  if (rate !== undefined && (!Number.isFinite(rate) || rate < 0))
    throw new RangeError('Invalid communication rate');
  const multiplier = (1 - m.order) / m.order;
  return {
    lowerNats: lower,
    upperNats: Math.max(lower, upper),
    gapNats: Math.max(0, upper - lower),
    objectiveAtWitnessNats: objective,
    inputCost: { numerator: costNumerator.toString(), denominator: String(pTotal) },
    divergencesNats: D.map((d) => d.value),
    gradient,
    orderContribution:
      rate === undefined
        ? null
        : {
            lowerNats: multiplier * (lower - rate),
            upperNats: multiplier * (Math.max(lower, upper) - rate),
            eligibleRandomCodingOrder: m.order >= 0.5,
          },
    scope: 'commuting-memoryless-channel-numerical-witness-bounds' as const,
  };
}
/** Bounded binary search grid: grid P points only provide lower witnesses,
 * while each q upper bound covers the full continuous cost polytope.
 */
export function searchBinaryAugustinCapacity(
  model: CommutingAugustinModel & { readonly gridDenominator: number },
) {
  const m = prepare(model);
  if (m.input !== 2 || m.output !== 2 || !int(model.gridDenominator, 2, 256))
    throw new RangeError('Invalid bounded binary Augustin grid');
  const N = model.gridDenominator;
  let bestLower = -Infinity,
    bestUpper = Infinity,
    bestP: number[] | null = null,
    bestQ: number[] | null = null,
    bestLowerQ: number[] | null = null;
  for (let i = 1; i < N; i++) {
    const auxiliaryWeights = [N - i, i],
      q = auxiliaryWeights.map((v) => v / N);
    const D = divergence(m, q);
    const upper = continuousUpper(
      m,
      D.map((d) => d.value),
    );
    if (upper < bestUpper) {
      bestUpper = upper;
      bestQ = auxiliaryWeights;
    }
    for (let k = 0; k <= N; k++) {
      const inputWeights = [N - k, k],
        cost = BigInt(N - k) * m.costs[0]! + BigInt(k) * m.costs[1]!;
      if (cost * m.denB > m.capB * BigInt(N)) continue;
      const p = k / N,
        obj = (1 - p) * D[0]!.value + p * D[1]!.value;
      const g = q.map((_, j) => (1 - p) * D[0]!.gradient[j]! + p * D[1]!.gradient[j]!);
      const lower = Math.max(0, obj + Math.min(...g) - g.reduce((a, v, j) => a + v * q[j]!, 0));
      if (lower > bestLower) {
        bestLower = lower;
        bestP = inputWeights;
        bestLowerQ = auxiliaryWeights;
      }
    }
  }
  if (bestP === null || bestQ === null || bestLowerQ === null || bestLower > bestUpper + 1e-10)
    throw new Error('Augustin grid witness invariant');
  return {
    lowerNats: bestLower,
    upperNats: Math.max(bestLower, bestUpper),
    gapNats: Math.max(0, bestUpper - bestLower),
    lowerWitness: { inputWeights: bestP, auxiliaryWeights: bestLowerQ },
    upperWitness: { auxiliaryWeights: bestQ },
    scope: 'bounded-grid-witnesses-not-discretized-capacity-upper' as const,
  };
}
