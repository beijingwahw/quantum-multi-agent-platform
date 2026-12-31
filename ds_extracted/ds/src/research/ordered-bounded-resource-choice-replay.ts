import type {
  OrderedBoundedResourceChoiceRequest,
  optimizeOrderedBoundedResourceChoices,
} from './ordered-bounded-resource-choice.js';
export type OrderedBoundedResourceChoiceReport = ReturnType<
  typeof optimizeOrderedBoundedResourceChoices
>;
/** Independent full mixed-radix population; independently validate the
 * optimum and original input identities, not the producer DP state path. */
export function verifyOrderedBoundedResourceChoices(
  input: OrderedBoundedResourceChoiceRequest,
  claimed: OrderedBoundedResourceChoiceReport,
  maximumIndependentChoices: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const n = r.tasks.length,
      safe = (v: number, min: number, max = Number.MAX_SAFE_INTEGER) =>
        Number.isSafeInteger(v) && v >= min && v <= max,
      id = (x: string) => typeof x === 'string' && x.trim().length > 0;
    if (
      !safe(n, 1, 64) ||
      !safe(r.maximumTotalUnits, 1, 1000000) ||
      !safe(r.maximumConcurrentTasks, 1, 64) ||
      !safe(r.maximumStates, 1, 100000) ||
      !safe(r.maximumTransitions, 1, 1000000) ||
      !safe(maximumIndependentChoices, 1, 1000000) ||
      new Set(r.tasks.map((t) => t.id)).size !== n ||
      r.tasks.some(
        (t) =>
          !id(t.id) ||
          t.choices.length > 128 ||
          new Set(t.choices.map((x) => x.sourceIndex)).size !== t.choices.length ||
          new Set(t.choices.map((x) => x.id)).size !== t.choices.length ||
          t.choices.some(
            (x) =>
              !id(x.id) || !safe(x.sourceIndex, 0) || !safe(x.units, 1) || !safe(x.costTicks, 0),
          ),
      )
    )
      return mismatch('Original ordered finite resource choice model or work cap invalid');
    const population = r.tasks.reduce((p, t) => p * BigInt(t.choices.length + 1), 1n);
    if (population > BigInt(maximumIndependentChoices))
      return {
        status: 'independent-resource-choice-population-withheld' as const,
        certificate: null,
      };
    type Selected = NonNullable<OrderedBoundedResourceChoiceReport['certificate']>['selected'];
    type Candidate = {
      selected: Selected;
      totalUnits: number;
      totalCostTicks: string;
      concurrentTasks: number;
      admissionVector: boolean[];
      sourceIndices: number[];
      cost: bigint;
    };
    let best: Candidate | null = null;
    const superior = (x: Candidate, y: Candidate) => {
      if (x.concurrentTasks !== y.concurrentTasks) return x.concurrentTasks > y.concurrentTasks;
      for (let i = 0; i < n; i++)
        if (x.admissionVector[i] !== y.admissionVector[i]) return x.admissionVector[i]!;
      if (x.totalUnits !== y.totalUnits) return x.totalUnits < y.totalUnits;
      if (x.cost !== y.cost) return x.cost < y.cost;
      const i = x.sourceIndices.findIndex((v, i) => v !== y.sourceIndices[i]);
      return i >= 0 && x.sourceIndices[i]! < y.sourceIndices[i]!;
    };
    for (let ordinal = 0n; ordinal < population; ordinal++) {
      let z = ordinal;
      const selected: Selected = [],
        admissionVector: boolean[] = [],
        sourceIndices: number[] = [];
      let units = 0,
        cost = 0n;
      for (const t of r.tasks) {
        const radix = BigInt(t.choices.length + 1),
          digit = Number(z % radix);
        z /= radix;
        const x = digit === 0 ? undefined : t.choices[digit - 1];
        admissionVector.push(x !== undefined);
        sourceIndices.push(x?.sourceIndex ?? -1);
        if (x) {
          units += x.units;
          cost += BigInt(x.costTicks);
          selected.push({
            taskId: t.id,
            choiceId: x.id,
            sourceIndex: x.sourceIndex,
            units: x.units,
            costTicks: x.costTicks,
          });
        }
      }
      if (units > r.maximumTotalUnits || selected.length > r.maximumConcurrentTasks) continue;
      const candidate = {
        selected,
        totalUnits: units,
        totalCostTicks: String(cost),
        concurrentTasks: selected.length,
        admissionVector,
        sourceIndices,
        cost,
      };
      if (!best || superior(candidate, best)) best = candidate;
    }
    if (!best) return mismatch('Original complete resource choices have no feasible empty plan');
    const expected = {
      selected: best.selected,
      totalUnits: best.totalUnits,
      totalCostTicks: best.totalCostTicks,
      concurrentTasks: best.concurrentTasks,
      admissionVector: best.admissionVector,
    };
    if (
      !Object.is(p.status, 'optimized-ordered-bounded-resource-choices') ||
      !Object.is(
        p.scope,
        'finite-ordered-preverified-multiple-choice-bounded-resource-optimization',
      ) ||
      !Object.is(c.optimalWithinOriginalPreverifiedOptionsEstablished, true) ||
      !safe(c.transitions, 1, r.maximumTransitions) ||
      !safe(c.peakStates, 1, r.maximumStates) ||
      JSON.stringify([
        c.selected,
        c.totalUnits,
        c.totalCostTicks,
        c.concurrentTasks,
        c.admissionVector,
      ]) !==
        JSON.stringify([
          expected.selected,
          expected.totalUnits,
          expected.totalCostTicks,
          expected.concurrentTasks,
          expected.admissionVector,
        ])
    )
      return mismatch('Original exact ordered bounded resource optimum differs');
    return {
      status: 'verified-ordered-bounded-resource-choices' as const,
      certificate: {
        ...expected,
        independentChoicePopulation: String(population),
        optimalWithinOriginalPreverifiedOptionsEstablished: true as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
