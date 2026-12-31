import type {
  HunterEventUnionBoundRequest,
  certifyHunterEventUnionBound,
} from './hunter-event-union-bound.js';
export type HunterEventUnionBoundReport = ReturnType<typeof certifyHunterEventUnionBound>;
/** Independently check the finite joint atom population and claimed tree,
 * then use Prim's algorithm to establish maximal total intersection credit. */
export function verifyHunterEventUnionBound(
  input: HunterEventUnionBoundRequest,
  claimed: HunterEventUnionBoundReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    n = r.events.length,
    D = r.denominator,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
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
    throw new RangeError('Invalid Hunter tree replay event menu');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    ids = new Map(r.events.map((x, i) => [x.id, i])),
    marginals = Array<number>(n).fill(0),
    pair = Array.from({ length: n }, () => Array<number>(n).fill(0));
  let actualUnion: number | null = null,
    work = 0;
  if (r.jointPopulation) {
    if (
      r.jointPopulation.length < 1 ||
      r.jointPopulation.length > 10000 ||
      new Set(r.jointPopulation.map((x) => x.id)).size !== r.jointPopulation.length
    )
      throw new RangeError('Invalid finite joint replay atoms');
    let mass = 0;
    actualUnion = 0;
    for (const atom of r.jointPopulation) {
      if (
        !atom.id ||
        !safe(atom.massUnits, 0, D) ||
        new Set(atom.occurredEventIds).size !== atom.occurredEventIds.length ||
        atom.occurredEventIds.some((x) => !ids.has(x))
      )
        throw new RangeError('Invalid joint replay atom');
      mass += atom.massUnits;
      const members = atom.occurredEventIds.map((x) => ids.get(x)!).sort((a, b) => a - b);
      if (members.length) actualUnion += atom.massUnits;
      for (let i = 0; i < members.length; i++) {
        const u = members[i]!;
        marginals[u] = marginals[u]! + atom.massUnits;
        if (++work > r.maximumWork)
          return { status: 'Hunter-replay-work-withheld' as const, certificate: null };
        for (let j = i + 1; j < members.length; j++) {
          if (++work > r.maximumWork)
            return { status: 'Hunter-replay-work-withheld' as const, certificate: null };
          const v = members[j]!;
          pair[u]![v] = pair[u]![v]! + atom.massUnits;
          pair[v]![u] = pair[u]![v]!;
        }
      }
    }
    if (mass !== D || marginals.some((x, i) => x > r.events[i]!.marginalUpperUnits))
      return mismatch('joint marginal containment differs');
  }
  const weights = Array.from({ length: n }, () => Array<number>(n).fill(0)),
    pairs = new Set<string>();
  for (const x of r.pairLowerBounds) {
    const i = ids.get(x.firstEventId),
      j = ids.get(x.secondEventId);
    if (i === undefined || j === undefined || i === j || !safe(x.lowerUnits, 0, D))
      throw new RangeError('Invalid replay pair identity or value');
    const k = Math.min(i, j) + ':' + Math.max(i, j);
    if (pairs.has(k)) throw new RangeError('Duplicate pair evidence');
    pairs.add(k);
    if (
      x.lowerUnits > pair[i]![j]! ||
      x.lowerUnits > Math.min(r.events[i]!.marginalUpperUnits, r.events[j]!.marginalUpperUnits)
    )
      return mismatch('joint pair lower evidence differs');
    weights[i]![j] = x.lowerUnits;
    weights[j]![i] = x.lowerUnits;
  }
  if (c.tree.length !== n - 1) return mismatch('claimed tree wrong edge count');
  const adjacency = Array.from({ length: n }, () => [] as number[]),
    used = new Set<string>();
  let credit = 0;
  for (const x of c.tree) {
    const i = ids.get(x.firstEventId),
      j = ids.get(x.secondEventId);
    if (i === undefined || j === undefined || i === j)
      return mismatch('claimed tree edge identity differs');
    const k = Math.min(i, j) + ':' + Math.max(i, j);
    if (used.has(k) || x.intersectionLowerUnits !== weights[i]![j])
      return mismatch('claimed tree duplicate edge or incorrect credit');
    used.add(k);
    adjacency[i]!.push(j);
    adjacency[j]!.push(i);
    credit += x.intersectionLowerUnits;
  }
  const reached = new Set<number>(),
    stack = [0];
  while (stack.length) {
    const i = stack.pop()!;
    if (reached.has(i)) continue;
    reached.add(i);
    stack.push(...adjacency[i]!);
  }
  if (reached.size !== n) return mismatch('claimed tree is disconnected');
  // Independent dense Prim certificate.
  const chosen = new Set([0]),
    bestEdge = weights[0]!.slice();
  let maximum = 0;
  for (let c = 1; c < n; c++) {
    let next = -1;
    for (let i = 0; i < n; i++) {
      if (++work > r.maximumWork)
        return { status: 'Hunter-replay-work-withheld' as const, certificate: null };
      if (!chosen.has(i) && (next < 0 || bestEdge[i]! > bestEdge[next]!)) next = i;
    }
    if (next < 0) return mismatch('complete weighted tree population missing');
    maximum += bestEdge[next]!;
    chosen.add(next);
    for (let i = 0; i < n; i++) {
      if (++work > r.maximumWork)
        return { status: 'Hunter-replay-work-withheld' as const, certificate: null };
      if (!chosen.has(i) && weights[next]![i]! > bestEdge[i]!) bestEdge[i] = weights[next]![i]!;
    }
  }
  const boole = r.events.reduce((s, x) => s + x.marginalUpperUnits, 0),
    upper = Math.min(D, boole - credit);
  if (
    credit !== maximum ||
    upper < 0 ||
    (actualUnion !== null && actualUnion > upper) ||
    JSON.stringify([
      p.status,
      p.scope,
      c.modelId,
      c.denominator,
      c.eventIds,
      c.booleSumUnits,
      c.treeIntersectionCreditUnits,
      c.booleUpperUnits,
      c.hunterUpperUnits,
      c.jointPopulationUnionUnits,
      c.maximumTreeCreditEstablished,
      c.targetEstablished,
      c.independenceAssumed,
      c.physicalProbabilityAuthenticated,
      c.hardwareExecuted,
    ]) !==
      JSON.stringify([
        'certified-Hunter-event-union-upper-bound',
        'exact-declared-event-Hunter-tree-union-upper-bound',
        r.modelId,
        D,
        r.events.map((x) => x.id),
        boole,
        credit,
        Math.min(D, boole),
        upper,
        actualUnion,
        true,
        upper <= r.targetRiskUpperUnits,
        false,
        false,
        false,
      ])
  )
    return mismatch('maximal tree credit, union upper bound or scope differs');
  return {
    status: 'verified-Hunter-event-union-upper-bound' as const,
    certificate: {
      hunterUpperUnits: upper,
      denominator: D,
      targetEstablished: upper <= r.targetRiskUpperUnits,
      hardwareExecuted: false as const,
    },
  };
}
