import { exactBinary64Units } from '../utils/exact-binary64.js';
export interface ColoredAssignmentQuotaRequest {
  readonly tasks: readonly string[];
  readonly agents: readonly string[];
  readonly quotas: ReadonlyArray<{ readonly color: string; readonly minimumUnits: number }>;
  /** null means ineligible; a color is a declared scheduling/resource class,
   * not an inferred personal characteristic. All quota units share a scale. */
  readonly edges: ReadonlyArray<
    ReadonlyArray<null | {
      readonly welfare: number;
      readonly color: string | null;
      readonly quotaUnits: number;
    }>
  >;
  readonly objective: 'strict-quotas' | 'minimum-total-deficit';
  readonly maxStates: number;
  readonly maxTransitions: number;
}
/** Exact small colored injection baseline. Capped quota vector plus used
 * agents is a sufficient additive state; no pairwise welfare coupling.
 * Distinct from polynomial additive-discrepancy rounding guarantees. */
export function optimizeColoredAssignmentQuotas(r: ColoredAssignmentQuotaRequest) {
  const m = r.tasks.length,
    n = r.agents.length,
    k = r.quotas.length;
  const int = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  const distinct = (xs: readonly string[]) =>
    new Set(xs).size === xs.length &&
    Array.from(xs).every((x) => typeof x === 'string' && !!x && x.length <= 256);
  const objective: unknown = r.objective;
  if (
    m < 1 ||
    m > 12 ||
    n < m ||
    n > 20 ||
    k < 1 ||
    k > 8 ||
    !distinct(r.tasks) ||
    !distinct(r.agents) ||
    r.edges.length !== m ||
    Array.from({ length: m }, (_, i) => r.edges[i]).some((row) => row?.length !== n) ||
    (objective !== 'strict-quotas' && objective !== 'minimum-total-deficit') ||
    !int(r.maxStates, 1, 100000) ||
    !int(r.maxTransitions, 1, 2000000)
  )
    throw new RangeError('Invalid finite colored assignment quota request');
  const colors = new Map<string, number>();
  for (let i = 0; i < k; i++) {
    const q = r.quotas[i];
    if (
      !q ||
      typeof q.color !== 'string' ||
      !q.color ||
      q.color.length > 256 ||
      colors.has(q.color) ||
      !int(q.minimumUnits, 0, 100000)
    )
      throw new RangeError('Invalid declared color quota');
    colors.set(q.color, i);
  }
  const edges = r.edges.map((row) =>
    Array.from({ length: n }, (_, a) => {
      const e = row[a];
      if (e === null) return null;
      if (e === undefined) throw new RangeError('Missing explicit colored assignment edge');
      const color = e.color === null ? null : colors.get(e.color);
      if (
        color === undefined ||
        !Number.isFinite(e.welfare) ||
        Math.abs(e.welfare) > 1e12 ||
        !int(e.quotaUnits, 0, 100000) ||
        (color === null && e.quotaUnits !== 0)
      )
        throw new RangeError('Invalid colored assignment edge');
      return { welfare: exactBinary64Units(e.welfare), color, units: e.quotaUnits };
    }),
  );
  type Node = { used: number; capped: number[]; welfare: bigint; assignment: number[] };
  const key = (used: number, counts: number[]) => used + ':' + counts.join(',');
  let statesVisited = 1,
    transitions = 0,
    layer = new Map<string, Node>([
      [
        '0:' + Array(k).fill(0).join(','),
        { used: 0, capped: Array<number>(k).fill(0), welfare: 0n, assignment: [] },
      ],
    ]);
  const common = {
    scope:
      'exact-declared-colored-additive-injection-quotas-not-sensitive-attribute-inference-or-hardware' as const,
  };
  const exhausted = () => ({
    ...common,
    status: 'budget-exhausted' as const,
    statesVisited,
    transitions,
    assignment: null,
    relaxedWitness: null,
  });
  for (let t = 0; t < m; t++) {
    const next = new Map<string, Node>();
    for (const state of layer.values())
      for (let agent = 0; agent < n; agent++) {
        const edge = edges[t]![agent];
        if (edge === null || edge === undefined || state.used & (1 << agent)) continue;
        if (transitions === r.maxTransitions) return exhausted();
        transitions++;
        const used = state.used | (1 << agent),
          capped = [...state.capped];
        if (edge.color !== null)
          capped[edge.color] = Math.min(
            r.quotas[edge.color]!.minimumUnits,
            capped[edge.color]! + edge.units,
          );
        const id = key(used, capped),
          welfare = state.welfare + edge.welfare,
          old = next.get(id);
        if (old === undefined) {
          if (statesVisited === r.maxStates) return exhausted();
          statesVisited++;
        }
        if (old === undefined || welfare > old.welfare)
          next.set(id, { used, capped, welfare, assignment: [...state.assignment, agent] });
      }
    layer = next;
  }
  if (layer.size === 0)
    return {
      ...common,
      status: 'hard-injection-infeasible' as const,
      statesVisited,
      transitions,
      assignment: null,
      relaxedWitness: null,
    };
  const deficit = (node: Node) =>
    node.capped.reduce((sum, x, i) => sum + r.quotas[i]!.minimumUnits - x, 0);
  let best: Node | null = null;
  for (const state of layer.values())
    if (
      best === null ||
      deficit(state) < deficit(best) ||
      (deficit(state) === deficit(best) && state.welfare > best.welfare)
    )
      best = state;
  if (best === null) throw new Error('Missing complete colored injection state');
  const selected = best;
  const counts = Array<number>(k).fill(0);
  let replay = 0n;
  for (const [t, agent] of best.assignment.entries()) {
    const e = edges[t]![agent]!;
    replay += e.welfare;
    if (e.color !== null) counts[e.color]! += e.units;
  }
  if (
    replay !== best.welfare ||
    new Set(best.assignment).size !== m ||
    counts.some((v, i) => Math.min(v, r.quotas[i]!.minimumUnits) !== selected.capped[i])
  )
    throw new Error('Colored assignment replay invariant');
  const witness = {
    pairs: best.assignment.map((agent, t) => ({ task: r.tasks[t]!, agent: r.agents[agent]! })),
    welfareNumerator: replay.toString(),
    exponent2: -1074 as const,
    totalDeficitUnits: deficit(best),
    quotas: r.quotas.map((q, i) => ({
      color: q.color,
      requiredUnits: q.minimumUnits,
      achievedUnits: counts[i]!,
      deficitUnits: Math.max(0, q.minimumUnits - counts[i]!),
    })),
  };
  if (r.objective === 'strict-quotas' && witness.totalDeficitUnits > 0)
    return {
      ...common,
      status: 'strict-quota-infeasible' as const,
      statesVisited,
      transitions,
      assignment: null,
      relaxedWitness: witness,
    };
  return {
    ...common,
    status:
      r.objective === 'strict-quotas'
        ? ('optimal-strict-quota' as const)
        : ('optimal-minimum-total-deficit' as const),
    statesVisited,
    transitions,
    assignment: witness,
    relaxedWitness: null,
  };
}
