/** Platform-neutral finite ordered task selection. Each admitted task
 * chooses exactly one preverified option; the inputs make no hardware
 * performance claim. Source indexes preserve the original alternative order. */
export interface OrderedBoundedResourceChoiceRequest {
  readonly tasks: ReadonlyArray<{
    readonly id: string;
    readonly choices: ReadonlyArray<{
      readonly sourceIndex: number;
      readonly id: string;
      readonly units: number;
      readonly costTicks: number;
    }>;
  }>;
  readonly maximumTotalUnits: number;
  readonly maximumConcurrentTasks: number;
  readonly maximumStates: number;
  readonly maximumTransitions: number;
}
type Selection = {
  choices: Array<number | null>;
  admissions: boolean[];
  count: number;
  units: number;
  cost: bigint;
};
export function optimizeOrderedBoundedResourceChoices(input: OrderedBoundedResourceChoiceRequest) {
  const r = structuredClone(input),
    scope = 'finite-ordered-preverified-multiple-choice-bounded-resource-optimization' as const,
    n = r.tasks.length,
    safe = (v: number, min: number, max = Number.MAX_SAFE_INTEGER) =>
      Number.isSafeInteger(v) && v >= min && v <= max,
    id = (x: string) => typeof x === 'string' && x.trim().length > 0;
  if (
    !safe(n, 1, 64) ||
    !safe(r.maximumTotalUnits, 1, 1000000) ||
    !safe(r.maximumConcurrentTasks, 1, 64) ||
    !safe(r.maximumStates, 1, 100000) ||
    !safe(r.maximumTransitions, 1, 1000000) ||
    new Set(r.tasks.map((t) => t.id)).size !== n ||
    r.tasks.some(
      (t) =>
        !id(t.id) ||
        t.choices.length > 128 ||
        new Set(t.choices.map((x) => x.sourceIndex)).size !== t.choices.length ||
        new Set(t.choices.map((x) => x.id)).size !== t.choices.length ||
        t.choices.some(
          (x) => !id(x.id) || !safe(x.sourceIndex, 0) || !safe(x.units, 1) || !safe(x.costTicks, 0),
        ),
    )
  )
    throw new RangeError('Invalid ordered finite resource choice model or work cap');
  const compare = (x: Selection, y: Selection) => {
    if (x.count !== y.count) return y.count - x.count;
    for (let i = 0; i < x.admissions.length; i++)
      if (x.admissions[i] !== y.admissions[i]) return x.admissions[i] ? -1 : 1;
    if (x.units !== y.units) return x.units - y.units;
    if (x.cost !== y.cost) return x.cost < y.cost ? -1 : 1;
    for (let i = 0; i < x.choices.length; i++)
      if (x.choices[i] !== y.choices[i]) return (x.choices[i] ?? -1) - (y.choices[i] ?? -1);
    return 0;
  };
  let dp: Selection[] = [{ choices: [], admissions: [], count: 0, units: 0, cost: 0n }],
    transitions = 0,
    peakStates = 1;
  for (const task of r.tasks) {
    const next = new Map<string, Selection>();
    for (const p of dp)
      for (const choice of [null, ...task.choices]) {
        if (++transitions > r.maximumTransitions)
          return {
            status: 'ordered-resource-choice-work-withheld' as const,
            scope,
            certificate: null,
          };
        const admit = choice !== null,
          count = p.count + (admit ? 1 : 0),
          units = p.units + (choice?.units ?? 0);
        if (count > r.maximumConcurrentTasks || units > r.maximumTotalUnits) continue;
        const state = {
            choices: [...p.choices, choice?.sourceIndex ?? null],
            admissions: [...p.admissions, admit],
            count,
            units,
            cost: p.cost + BigInt(choice?.costTicks ?? 0),
          },
          key = count + ':' + units,
          old = next.get(key);
        if (!old) {
          if (next.size >= r.maximumStates)
            return {
              status: 'ordered-resource-choice-work-withheld' as const,
              scope,
              certificate: null,
            };
          next.set(key, state);
        } else if (compare(state, old) < 0) next.set(key, state);
      }
    dp = [...next.values()];
    peakStates = Math.max(peakStates, dp.length);
  }
  const best = dp.sort(compare)[0]!,
    selected = best.choices.flatMap((sourceIndex, i) => {
      if (sourceIndex === null) return [];
      const t = r.tasks[i]!,
        x = t.choices.find((c) => c.sourceIndex === sourceIndex)!;
      return [
        { taskId: t.id, choiceId: x.id, sourceIndex, units: x.units, costTicks: x.costTicks },
      ];
    });
  return {
    status: 'optimized-ordered-bounded-resource-choices' as const,
    scope,
    certificate: {
      selected,
      totalUnits: best.units,
      totalCostTicks: String(best.cost),
      concurrentTasks: best.count,
      admissionVector: best.admissions,
      transitions,
      peakStates,
      optimalWithinOriginalPreverifiedOptionsEstablished: true as const,
    },
  };
}
