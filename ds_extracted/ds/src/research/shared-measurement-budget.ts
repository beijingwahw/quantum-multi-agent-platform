import { createHash } from 'node:crypto';

export interface MeasurementStreamForecast {
  readonly id: string;
  /** One statistical attempt includes ALL fragment occupancies and repeat delays. */
  readonly fragmentTicks: readonly number[];
  /** Variance of the complete weighted joint score, in scoreScale^2 units. */
  readonly varianceNumerator: number;
  readonly maxAttempts: number;
}
export interface MeasurementRecipeForecast {
  readonly id: string;
  readonly mode: 'direct' | 'cut';
  /** Signed group bias in scoreScale units, NOT its absolute magnitude. */
  readonly biasNumerator: number;
  readonly streams: readonly MeasurementStreamForecast[];
}
export interface MeasurementGroupForecast {
  readonly id: string;
  readonly recipes: readonly MeasurementRecipeForecast[];
}
export interface SharedMeasurementBudgetRequest {
  readonly targetDigest: string;
  readonly forecastId: string;
  readonly origin: 'synthetic' | 'exact-simulation' | 'frozen-forecast';
  readonly scoreScale: number;
  readonly timeBudgetTicks: number;
  readonly groups: readonly MeasurementGroupForecast[];
  /** Optional independently frozen fixed-recipe identity, ordered by group. */
  readonly fixedRecipeIds?: readonly string[];
  readonly maxWork?: number;
}
export interface SharedMeasurementPlan {
  readonly recipeIds: readonly string[];
  readonly modes: ReadonlyArray<MeasurementRecipeForecast['mode']>;
  readonly allocations: ReadonlyArray<{
    readonly groupId: string;
    readonly recipeId: string;
    readonly streamId: string;
    readonly attempts: number;
    readonly attemptTicks: number;
    readonly physicalExecutions: number;
  }>;
  readonly occupiedTicks: number;
  readonly physicalExecutions: number;
  readonly exactMse: { readonly numerator: string; readonly denominator: string };
  readonly modeledRmse: number;
}
export interface SharedMeasurementBudgetReport {
  readonly modelDigest: string;
  readonly forecastId: string;
  readonly origin: SharedMeasurementBudgetRequest['origin'];
  readonly timeBudgetTicks: number;
  readonly best: SharedMeasurementPlan | null;
  readonly homogeneous: SharedMeasurementPlan | null;
  readonly fixed: SharedMeasurementPlan | null;
  readonly plansEnumerated: number;
  readonly workUnits: number;
  readonly assumption: 'independent-complete-attempts-and-streams';
}

const isArray = (value: unknown): boolean => Array.isArray(value);
const isDense = (value: readonly unknown[]): boolean => {
  for (let i = 0; i < value.length; i++) if (!Object.hasOwn(value, i)) return false;
  return true;
};
const MAX_ATTEMPTS = 256;
const HARD_WORK = 2_000_000;
const validId = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= 256;
const integer = (value: number, min: number, max: number): boolean =>
  Number.isSafeInteger(value) && value >= min && value <= max;
function gcd(a: bigint, b: bigint): bigint {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
interface Cell {
  groupId: string;
  recipeId: string;
  stream: MeasurementStreamForecast;
  ticks: number;
}
interface Allocation {
  numerator: bigint;
  counts: number[];
  ticks: number;
}

/**
 * arXiv:2612.40957v1, Sec. 3.2–3.3: independent complete-attempt variance,
 * signed total bias, same occupancy budget. This bounded integer reference
 * enumerates the recipe menu and uses exact BigInt common-denominator DP,
 * not the continuous shortcut (which can be wrong at integer/cap boundaries).
 * Forecast inputs are declared fixed-point moments. No measured/QPU claim,
 * no retrospective use of target outcomes, no queue or compile-time inference.
 */
export function planSharedMeasurementBudget(
  request: SharedMeasurementBudgetRequest,
): SharedMeasurementBudgetReport {
  const { targetDigest, forecastId, origin, scoreScale, timeBudgetTicks: budget, groups } = request;
  const maxWork = request.maxWork ?? HARD_WORK;
  if (
    typeof targetDigest !== 'string' ||
    !/^[a-f0-9]{64}$/.test(targetDigest) ||
    !validId(forecastId) ||
    !['synthetic', 'exact-simulation', 'frozen-forecast'].includes(origin) ||
    !integer(scoreScale, 1, 1_000_000_000) ||
    !integer(budget, 1, 4096) ||
    !integer(maxWork, 1, HARD_WORK) ||
    !isArray(groups) ||
    groups.length < 1 ||
    groups.length > 8 ||
    !isDense(groups)
  )
    throw new RangeError('Invalid shared measurement budget context');
  const groupIds = new Set<string>();
  let plans = 1,
    maxCount = 1;
  for (const group of groups) {
    if (
      !validId(group.id) ||
      groupIds.has(group.id) ||
      !isArray(group.recipes) ||
      group.recipes.length < 1 ||
      group.recipes.length > 16 ||
      !isDense(group.recipes)
    )
      throw new RangeError('Invalid or duplicate group');
    groupIds.add(group.id);
    plans *= group.recipes.length;
    if (plans > 1024) throw new RangeError('Recipe menu exceeds bounded exact enumeration');
    const recipeIds = new Set<string>();
    for (const recipe of group.recipes) {
      if (
        !validId(recipe.id) ||
        recipeIds.has(recipe.id) ||
        !['direct', 'cut'].includes(recipe.mode) ||
        !integer(recipe.biasNumerator, -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER) ||
        !isArray(recipe.streams) ||
        recipe.streams.length < 1 ||
        recipe.streams.length > 8 ||
        !isDense(recipe.streams)
      )
        throw new RangeError('Invalid or duplicate recipe');
      recipeIds.add(recipe.id);
      const streamIds = new Set<string>();
      for (const stream of recipe.streams) {
        if (
          !validId(stream.id) ||
          streamIds.has(stream.id) ||
          !integer(stream.varianceNumerator, 0, Number.MAX_SAFE_INTEGER) ||
          !integer(stream.maxAttempts, 1, MAX_ATTEMPTS) ||
          !isArray(stream.fragmentTicks) ||
          stream.fragmentTicks.length < 1 ||
          stream.fragmentTicks.length > 16 ||
          !isDense(stream.fragmentTicks) ||
          stream.fragmentTicks.some((t) => !integer(t, 1, 4096)) ||
          (recipe.mode === 'direct' && stream.fragmentTicks.length !== 1) ||
          (recipe.mode === 'cut' && stream.fragmentTicks.length < 2)
        )
          throw new RangeError('Invalid or duplicate complete-attempt stream');
        streamIds.add(stream.id);
        const ticks = stream.fragmentTicks.reduce((a, b) => a + b, 0);
        maxCount = Math.max(maxCount, Math.min(stream.maxAttempts, Math.floor(budget / ticks)));
      }
    }
  }
  const fixed = request.fixedRecipeIds;
  if (
    fixed !== undefined &&
    (!isArray(fixed) ||
      fixed.length !== groups.length ||
      !isDense(fixed) ||
      fixed.some((id, i) => !groups[i]!.recipes.some((r) => r.id === id)))
  )
    throw new RangeError('Fixed recipe identity does not cover the declared menu');
  let common = 1n;
  for (let n = 2; n <= maxCount; n++) {
    const value = BigInt(n);
    common = (common / gcd(common, value)) * value;
  }
  const denominator = BigInt(scoreScale) ** 2n * common;
  let workUnits = 0,
    plansEnumerated = 0;
  function allocate(cells: readonly Cell[]): Allocation | null {
    const minimum = cells.reduce((sum, c) => sum + c.ticks, 0);
    if (minimum > budget) return null;
    let prior = new Map<number, Allocation>([[0, { numerator: 0n, counts: [], ticks: 0 }]]);
    let remaining = minimum;
    for (const cell of cells) {
      remaining -= cell.ticks;
      const next = new Map<number, Allocation>();
      const variance = BigInt(cell.stream.varianceNumerator);
      const terms = Array.from(
        { length: Math.min(cell.stream.maxAttempts, Math.floor(budget / cell.ticks)) + 1 },
        (_, n) => (n === 0 ? 0n : variance * (common / BigInt(n))),
      );
      for (const [used, old] of prior) {
        const cap = Math.min(
          cell.stream.maxAttempts,
          Math.floor((budget - used - remaining) / cell.ticks),
        );
        for (let n = 1; n <= cap; n++) {
          if (++workUnits > maxWork)
            throw new RangeError('Shared measurement exact DP work budget exhausted');
          const ticks = used + n * cell.ticks,
            numerator = old.numerator + terms[n]!;
          const existing = next.get(ticks);
          if (!existing || numerator < existing.numerator)
            next.set(ticks, { numerator, counts: [...old.counts, n], ticks });
        }
      }
      prior = next;
    }
    let best: Allocation | null = null;
    for (const candidate of prior.values()) {
      if (
        best === null ||
        candidate.numerator < best.numerator ||
        (candidate.numerator === best.numerator && candidate.ticks < best.ticks)
      )
        best = candidate;
    }
    return best;
  }
  interface Scored {
    value: bigint;
    plan: SharedMeasurementPlan;
  }
  let best: Scored | null = null,
    homogeneous: Scored | null = null,
    fixedPlan: Scored | null = null;
  function preferred(a: Scored, b: Scored | null): boolean {
    return (
      b === null ||
      a.value < b.value ||
      (a.value === b.value && a.plan.occupiedTicks < b.plan.occupiedTicks)
    );
  }
  function inspect(recipes: readonly MeasurementRecipeForecast[]): void {
    plansEnumerated++;
    const cells = recipes.flatMap((recipe, i) =>
      recipe.streams.map((stream) => ({
        groupId: groups[i]!.id,
        recipeId: recipe.id,
        stream,
        ticks: stream.fragmentTicks.reduce((a, b) => a + b, 0),
      })),
    );
    const allocation = allocate(cells);
    if (!allocation) return;
    const bias = recipes.reduce((sum, recipe) => sum + BigInt(recipe.biasNumerator), 0n);
    const value = bias * bias * common + allocation.numerator;
    const divisor = gcd(value, denominator);
    const allocations = cells.map((cell, i) => ({
      groupId: cell.groupId,
      recipeId: cell.recipeId,
      streamId: cell.stream.id,
      attempts: allocation.counts[i]!,
      attemptTicks: cell.ticks,
      physicalExecutions: allocation.counts[i]! * cell.stream.fragmentTicks.length,
    }));
    // common has <= 363 bits; numeric conversion is for display only.
    const plan: SharedMeasurementPlan = {
      recipeIds: recipes.map((r) => r.id),
      modes: recipes.map((r) => r.mode),
      allocations,
      occupiedTicks: allocation.ticks,
      physicalExecutions: allocations.reduce((sum, a) => sum + a.physicalExecutions, 0),
      exactMse: {
        numerator: (value / divisor).toString(),
        denominator: (denominator / divisor).toString(),
      },
      modeledRmse: Math.sqrt(Number(value) / Number(denominator)),
    };
    const candidate = { value, plan };
    if (preferred(candidate, best)) best = candidate;
    if (recipes.every((r) => r.mode === recipes[0]!.mode) && preferred(candidate, homogeneous))
      homogeneous = candidate;
    if (fixed && recipes.every((r, i) => r.id === fixed[i])) fixedPlan = candidate;
  }
  function visit(recipes: MeasurementRecipeForecast[]): void {
    if (recipes.length === groups.length) {
      inspect(recipes);
      return;
    }
    for (const recipe of groups[recipes.length]!.recipes) visit([...recipes, recipe]);
  }
  visit([]);
  const planOf = (scored: Scored | null) => scored?.plan ?? null;
  // Hash only declared forecast inputs; this is integrity identity, not attestation.
  const canonicalGroups = groups.map((g) => ({
    id: g.id,
    recipes: g.recipes.map((r) => ({
      id: r.id,
      mode: r.mode,
      biasNumerator: r.biasNumerator,
      streams: r.streams.map((s) => ({
        id: s.id,
        fragmentTicks: [...s.fragmentTicks],
        varianceNumerator: s.varianceNumerator,
        maxAttempts: s.maxAttempts,
      })),
    })),
  }));
  const modelDigest = createHash('sha256')
    .update(
      JSON.stringify({
        targetDigest,
        forecastId,
        origin,
        scoreScale,
        timeBudgetTicks: budget,
        groups: canonicalGroups,
        fixedRecipeIds: fixed ?? null,
      }),
    )
    .digest('hex');
  return {
    modelDigest,
    forecastId,
    origin,
    timeBudgetTicks: budget,
    best: planOf(best),
    homogeneous: planOf(homogeneous),
    fixed: planOf(fixedPlan),
    plansEnumerated,
    workUnits,
    assumption: 'independent-complete-attempts-and-streams',
  };
}
