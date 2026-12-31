export interface HunterEventUnionBoundRequest {
  readonly modelId: string;
  readonly denominator: number;
  readonly events: ReadonlyArray<{ readonly id: string; readonly marginalUpperUnits: number }>;
  /** An explicit disjoint finite joint population, not inferred pair independence. */
  readonly jointPopulation?: ReadonlyArray<{
    readonly id: string;
    readonly massUnits: number;
    readonly occurredEventIds: readonly string[];
  }>;
  /** Only these jointly validated pair lower bounds may be used; absent pairs have zero. */
  readonly pairLowerBounds: ReadonlyArray<{
    readonly firstEventId: string;
    readonly secondEventId: string;
    readonly lowerUnits: number;
  }>;
  readonly targetRiskUpperUnits: number;
  readonly maximumWork: number;
}
/** Hunter (1976) maximum spanning-tree union upper bound. Verify supplied
 * pair lower bounds against an explicit finite joint population; without
 * joint evidence use zero intersection credit and retain Boole. */
export function certifyHunterEventUnionBound(input: HunterEventUnionBoundRequest) {
  const r = structuredClone(input),
    scope = 'exact-declared-event-Hunter-tree-union-upper-bound' as const,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b,
    n = r.events.length,
    D = r.denominator;
  if (
    !r.modelId ||
    !safe(D, 1, 1000000000) ||
    !safe(n, 1, 256) ||
    !safe(r.targetRiskUpperUnits, 0, D) ||
    !safe(r.maximumWork, 1, 10000000) ||
    r.events.some((x) => !x.id || !safe(x.marginalUpperUnits, 0, D)) ||
    new Set(r.events.map((x) => x.id)).size !== n ||
    r.pairLowerBounds.length > (n * (n - 1)) / 2
  )
    throw new RangeError('Invalid finite event union bound menu');
  if (!r.jointPopulation && r.pairLowerBounds.some((x) => x.lowerUnits > 0))
    return {
      status: 'Hunter-joint-intersection-evidence-withheld' as const,
      scope,
      certificate: null,
    };
  const ids = new Map(r.events.map((x, i) => [x.id, i])),
    key = (i: number, j: number) => (i < j ? i + ':' + j : j + ':' + i),
    marginals = Array<number>(n).fill(0),
    actual = new Map<string, number>();
  let trueUnion: number | null = null,
    work = 0;
  if (r.jointPopulation) {
    if (
      r.jointPopulation.length < 1 ||
      r.jointPopulation.length > 10000 ||
      new Set(r.jointPopulation.map((x) => x.id)).size !== r.jointPopulation.length
    )
      throw new RangeError('Invalid finite joint event population');
    let mass = 0;
    trueUnion = 0;
    for (const atom of r.jointPopulation) {
      if (
        !atom.id ||
        !safe(atom.massUnits, 0, D) ||
        new Set(atom.occurredEventIds).size !== atom.occurredEventIds.length ||
        atom.occurredEventIds.some((id) => !ids.has(id))
      )
        throw new RangeError('Invalid joint event atom');
      mass += atom.massUnits;
      if (atom.occurredEventIds.length) trueUnion += atom.massUnits;
      const members = atom.occurredEventIds.map((x) => ids.get(x)!);
      for (const [i, u] of members.entries()) {
        if (++work > r.maximumWork)
          return { status: 'Hunter-population-work-withheld' as const, scope, certificate: null };
        marginals[u] = marginals[u]! + atom.massUnits;
        for (let j = i + 1; j < members.length; j++) {
          if (++work > r.maximumWork)
            return { status: 'Hunter-population-work-withheld' as const, scope, certificate: null };
          const k = key(u, members[j]!);
          actual.set(k, (actual.get(k) ?? 0) + atom.massUnits);
        }
      }
    }
    if (mass !== D || marginals.some((x, i) => x > r.events[i]!.marginalUpperUnits))
      return { status: 'Hunter-joint-marginal-proof-withheld' as const, scope, certificate: null };
  }
  const supplied = new Map<string, number>();
  for (const x of r.pairLowerBounds) {
    const i = ids.get(x.firstEventId),
      j = ids.get(x.secondEventId);
    if (
      i === undefined ||
      j === undefined ||
      i === j ||
      !safe(x.lowerUnits, 0, D) ||
      supplied.has(key(i, j))
    )
      throw new RangeError('Invalid pair intersection identity or bound');
    if (
      x.lowerUnits > (actual.get(key(i, j)) ?? 0) ||
      x.lowerUnits > Math.min(r.events[i]!.marginalUpperUnits, r.events[j]!.marginalUpperUnits)
    )
      return {
        status: 'Hunter-joint-intersection-proof-withheld' as const,
        scope,
        certificate: null,
      };
    supplied.set(key(i, j), x.lowerUnits);
  }
  const edges = [];
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      if (++work > r.maximumWork)
        return { status: 'Hunter-tree-work-withheld' as const, scope, certificate: null };
      edges.push({ i, j, weight: supplied.get(key(i, j)) ?? 0 });
    }
  edges.sort((a, b) => b.weight - a.weight || a.i - b.i || a.j - b.j);
  const parents = Array.from({ length: n }, (_, i) => i),
    root = (i: number) => {
      while (parents[i] !== i) i = parents[i]!;
      return i;
    },
    tree = [];
  let discount = 0;
  for (const e of edges) {
    if (++work > r.maximumWork)
      return { status: 'Hunter-tree-work-withheld' as const, scope, certificate: null };
    const a = root(e.i),
      b = root(e.j);
    if (a === b) continue;
    parents[a] = b;
    discount += e.weight;
    tree.push({
      firstEventId: r.events[e.i]!.id,
      secondEventId: r.events[e.j]!.id,
      intersectionLowerUnits: e.weight,
    });
    if (tree.length === n - 1) break;
  }
  const boole = r.events.reduce((s, x) => s + x.marginalUpperUnits, 0),
    refined = boole - discount;
  if (refined < 0 || (trueUnion !== null && trueUnion > refined))
    throw new Error('Hunter tree bound invariant');
  return {
    status: 'certified-Hunter-event-union-upper-bound' as const,
    scope,
    certificate: {
      modelId: r.modelId,
      denominator: D,
      eventIds: r.events.map((x) => x.id),
      tree,
      booleSumUnits: boole,
      treeIntersectionCreditUnits: discount,
      booleUpperUnits: Math.min(D, boole),
      hunterUpperUnits: Math.min(D, refined),
      jointPopulationUnionUnits: trueUnion,
      maximumTreeCreditEstablished: true as const,
      targetEstablished: Math.min(D, refined) <= r.targetRiskUpperUnits,
      independenceAssumed: false as const,
      physicalProbabilityAuthenticated: false as const,
      hardwareExecuted: false as const,
    },
  };
}
