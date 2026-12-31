/** Matched fold-pass-budget comparison for grouped Richardson observations. */
import { createHash } from 'node:crypto';
export interface WeightedPopulationOutcome {
  /** Joint within-shot weighted observable result, not an independent-term marginal. */
  readonly value: number;
  /** Exact positive mass numerator on this distribution's common denominator. */
  readonly mass: number;
}
export interface RichardsonGroupedPopulation {
  readonly id: string;
  readonly maxAbsValue: number;
  /** Scale 1 is a single shared population; the two protocols cannot disagree here. */
  readonly raw: readonly WeightedPopulationOutcome[];
  readonly folded: ReadonlyArray<{
    readonly scale: number;
    readonly local: readonly WeightedPopulationOutcome[];
    readonly global: readonly WeightedPopulationOutcome[];
  }>;
}
export interface RichardsonGroupBudgetRequest {
  readonly contextId: string;
  readonly reference: 'synthetic' | 'exact-simulation';
  readonly idealMean: number;
  readonly order: 1 | 2 | 3 | 4;
  readonly nativeGatesPerPass: number;
  /** One shot at fold scale s consumes exactly s of these units. */
  readonly foldPassBudget: number;
  readonly groups: readonly RichardsonGroupedPopulation[];
  readonly maxWork?: number;
}
export interface GroupShotAllocation {
  readonly groupId: string;
  readonly scale: number;
  readonly shots: number;
  readonly mean: number;
  readonly populationVariance: number;
}
export interface GroupBudgetError {
  readonly mean: number;
  readonly variance: number;
  readonly squaredBias: number;
  readonly mse: number;
}
export interface GroupBudgetProtocol {
  readonly shots: number;
  readonly allocations: readonly GroupShotAllocation[];
  readonly error: GroupBudgetError;
  readonly noSignalControl: GroupBudgetError;
  readonly modeledImprovement: boolean;
}
export interface RichardsonGroupBudgetReport {
  readonly modelDigest: string;
  readonly foldPassBudget: number;
  readonly modeledNativeGateVisits: string;
  readonly weights: readonly number[];
  readonly reference: RichardsonGroupBudgetRequest['reference'];
  readonly raw: Omit<GroupBudgetProtocol, 'noSignalControl' | 'modeledImprovement'>;
  readonly local: GroupBudgetProtocol;
  readonly global: GroupBudgetProtocol;
  readonly workUnits: number;
}
interface Population {
  mean: number;
  variance: number;
  secondMoment: number;
}
interface Cell {
  groupId: string;
  scale: number;
  weight: number;
  population: Population;
}
const HARD_WORK = 12_000_000;
function population(outcomes: readonly WeightedPopulationOutcome[], bound: number): Population {
  if (outcomes.length < 1 || outcomes.length > 4096)
    throw new RangeError('Invalid population length');
  let total = 0n;
  const values = new Set<number>();
  for (const o of outcomes) {
    if (
      !Number.isFinite(o.value) ||
      Math.abs(o.value) > bound ||
      values.has(o.value) ||
      !Number.isSafeInteger(o.mass) ||
      o.mass < 1
    )
      throw new RangeError('Invalid or duplicate joint population outcome');
    values.add(o.value);
    total += BigInt(o.mass);
  }
  if (total > BigInt(Number.MAX_SAFE_INTEGER))
    throw new RangeError('Population denominator exceeds safe integer range');
  const d = Number(total);
  const mean = outcomes.reduce((sum, o) => sum + (o.mass / d) * o.value, 0);
  const variance = outcomes.reduce((sum, o) => sum + (o.mass / d) * (o.value - mean) ** 2, 0);
  const secondMoment = outcomes.reduce((sum, o) => sum + (o.mass / d) * o.value ** 2, 0);
  return { mean, variance, secondMoment };
}
function error(mean: number, variance: number, ideal: number): GroupBudgetError {
  const squaredBias = (mean - ideal) ** 2;
  return { mean, variance, squaredBias, mse: squaredBias + variance };
}
/**
 * arXiv:2612.41114v1 Eq. (54)-(55) groups commuting observables and accounts
 * for within-shot covariance. Here the full population of the *joint
 * weighted outcome* is declared, so its variance already includes covariance.
 * Distinct group/scale shots are assumed independent. Instead of equal shots,
 * a bounded integer DP minimizes sum(w^2 Var/n) with one or more shots per
 * cell and an identical exact fold-pass budget. Runtime, readout grouping
 * overhead and calibration costs are intentionally not inferred.
 */
export function evaluateRichardsonGroupBudget(
  request: RichardsonGroupBudgetRequest,
): RichardsonGroupBudgetReport {
  const {
    contextId,
    reference,
    idealMean,
    order,
    nativeGatesPerPass,
    foldPassBudget: B,
    groups,
  } = request;
  const maxWork = request.maxWork ?? HARD_WORK;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !['synthetic', 'exact-simulation'].includes(reference) ||
    !Number.isFinite(idealMean) ||
    ![1, 2, 3, 4].includes(order) ||
    !Number.isSafeInteger(nativeGatesPerPass) ||
    nativeGatesPerPass < 1 ||
    !Number.isSafeInteger(B) ||
    B < 1 ||
    B > 8192 ||
    groups.length < 1 ||
    groups.length > 32 ||
    !Number.isSafeInteger(maxWork) ||
    maxWork < 1 ||
    maxWork > HARD_WORK
  )
    throw new RangeError('Invalid Richardson grouped budget context');
  const factors = Array.from({ length: order + 1 }, (_, i) => 2 * i + 1),
    weights = factors.map((s, i) =>
      factors.reduce((w, t, j) => (i === j ? w : (w * t) / (t - s)), 1),
    );
  if (B < groups.length * (order + 1) ** 2)
    throw new RangeError('Fold budget cannot fund every group and scale');
  const raw: Cell[] = [],
    local: Cell[] = [],
    global: Cell[] = [],
    groupIds = new Set<string>();
  let boundSum = 0,
    rows = 0;
  for (const group of groups) {
    if (
      typeof group.id !== 'string' ||
      !group.id.trim() ||
      groupIds.has(group.id) ||
      !Number.isFinite(group.maxAbsValue) ||
      group.maxAbsValue < 0 ||
      group.maxAbsValue > 1e12 ||
      group.folded.length !== order
    )
      throw new RangeError('Invalid or duplicate grouped population');
    groupIds.add(group.id);
    boundSum += group.maxAbsValue;
    rows += group.raw.length;
    const pr = population(group.raw, group.maxAbsValue);
    raw.push({ groupId: group.id, scale: 1, weight: 1, population: pr });
    const make = (scale: number, weight: number, population: Population): Cell => ({
      groupId: group.id,
      scale,
      weight,
      population,
    });
    local.push(make(1, weights[0]!, pr));
    global.push(make(1, weights[0]!, pr));
    const byScale = new Map(group.folded.map((f) => [f.scale, f]));
    for (let j = 1; j < factors.length; j++) {
      const s = factors[j]!,
        f = byScale.get(s);
      if (!f) throw new RangeError('Folded groups must cover complete odd factors exactly');
      rows += f.local.length + f.global.length;
      if (rows > 100_000) throw new RangeError('Grouped population row limit exceeded');
      local.push(make(s, weights[j]!, population(f.local, group.maxAbsValue)));
      global.push(make(s, weights[j]!, population(f.global, group.maxAbsValue)));
    }
  }
  if (Math.abs(idealMean) > boundSum)
    throw new RangeError('Ideal observable mean exceeds declared group support');
  let workUnits = 0;
  function allocate(cells: readonly Cell[]): number[] {
    let prior = new Float64Array(B + 1).fill(Infinity);
    prior[0] = 0;
    const witnesses: Int32Array[] = [];
    let minimum = 0;
    for (const cell of cells) {
      const next = new Float64Array(B + 1).fill(Infinity),
        chosen = new Int32Array(B + 1);
      const a = cell.weight ** 2 * cell.population.variance,
        cost = cell.scale;
      for (let used = minimum; used <= B - cost; used++) {
        if (!Number.isFinite(prior[used]!)) continue;
        for (let shots = 1, dest = used + cost; dest <= B; shots++, dest += cost) {
          if (++workUnits > maxWork)
            throw new RangeError('Grouped budget optimization work limit exceeded');
          const candidate = prior[used]! + a / shots;
          if (candidate < next[dest]!) {
            next[dest] = candidate;
            chosen[dest] = shots;
          }
        }
      }
      witnesses.push(chosen);
      prior = next;
      minimum += cost;
    }
    if (!Number.isFinite(prior[B]!)) throw new Error('Exact budget is infeasible');
    const allocation = new Array<number>(cells.length);
    let remaining = B;
    for (let j = cells.length - 1; j >= 0; j--) {
      const n = witnesses[j]![remaining]!;
      if (n < 1) throw new Error('Missing group allocation witness');
      allocation[j] = n;
      remaining -= n * cells[j]!.scale;
    }
    if (remaining !== 0) throw new Error('Group allocation budget mismatch');
    return allocation;
  }
  function summarize(cells: readonly Cell[], allocation: readonly number[]) {
    let mean = 0,
      variance = 0,
      controlMean = 0,
      controlVariance = 0,
      shots = 0;
    const allocations = cells.map((c, i) => {
      const n = allocation[i]!,
        pop = c.population,
        w = c.weight;
      shots += n;
      mean += w * pop.mean;
      variance += (w * w * pop.variance) / n;
      controlMean += c.scale === 1 ? w * pop.mean : 0;
      controlVariance += (w * w * (c.scale === 1 ? pop.variance : pop.secondMoment)) / n;
      return {
        groupId: c.groupId,
        scale: c.scale,
        shots: n,
        mean: pop.mean,
        populationVariance: pop.variance,
      };
    });
    return {
      shots,
      allocations,
      error: error(mean, variance, idealMean),
      noSignalControl: error(controlMean, controlVariance, idealMean),
    };
  }
  const rawSummary = summarize(raw, allocate(raw));
  function protocol(cells: readonly Cell[]): GroupBudgetProtocol {
    const s = summarize(cells, allocate(cells)),
      tol =
        128 *
        Number.EPSILON *
        Math.max(1, s.error.mse, s.noSignalControl.mse, rawSummary.error.mse);
    return {
      ...s,
      modeledImprovement:
        s.error.mse + tol < rawSummary.error.mse && s.error.mse + tol < s.noSignalControl.mse,
    };
  }
  const localReport = protocol(local),
    globalReport = protocol(global);
  const digest = createHash('sha256')
    .update(
      JSON.stringify({
        contextId,
        reference,
        idealMean,
        order,
        nativeGatesPerPass,
        B,
        groups: groups.map((g) => ({
          id: g.id,
          maxAbsValue: g.maxAbsValue,
          raw: g.raw.map((o) => ({ value: o.value, mass: o.mass })),
          folded: g.folded.map((f) => ({
            scale: f.scale,
            local: f.local.map((o) => ({ value: o.value, mass: o.mass })),
            global: f.global.map((o) => ({ value: o.value, mass: o.mass })),
          })),
        })),
      }),
    )
    .digest('hex');
  return {
    modelDigest: digest,
    reference,
    foldPassBudget: B,
    modeledNativeGateVisits: (BigInt(B) * BigInt(nativeGatesPerPass)).toString(),
    weights,
    raw: { shots: rawSummary.shots, allocations: rawSummary.allocations, error: rawSummary.error },
    local: localReport,
    global: globalReport,
    workUnits,
  };
}
