import { selectPriorityFeasibleBatch } from './priority-feasible-batch.js';

export interface EligibilityCardinalityProof {
  readonly status: 'exact' | 'above-cap' | 'infeasible' | 'budget-exceeded';
  /** Exact only if status=exact, otherwise cap+1 for a proved above-cap. */
  readonly dimension: number | null;
  readonly work: number;
  readonly peakStates: number;
  readonly components: number;
}
const valid = (n: number, a: number, b: number) => Number.isSafeInteger(n) && n >= a && n <= b;

/** Count rectangular permanent of a declared binary eligibility matrix by
 * independent connected components and subset masks. Counts saturate at
 * cap+1 per identical used-agent set; all such prefixes have identical
 * continuation options, so saturation cannot invent or lose an admitted
 * complete-basis cardinality. No incomplete search is a proof. */
export function certifyEligibilityCardinality(
  eligibility: ReadonlyArray<readonly boolean[]>,
  agentCount: number,
  cap: number,
  maxWork = 100_000,
  maxStates = 8192,
): EligibilityCardinalityProof {
  if (
    !valid(agentCount, 0, 100000) ||
    !valid(eligibility.length, 0, 128) ||
    !valid(cap, 1, 2 ** 21) ||
    !valid(maxWork, 1, 2_000_000) ||
    !valid(maxStates, 1, 65536) ||
    eligibility.length * agentCount > 1_000_000
  )
    throw new RangeError('Invalid eligibility cardinality proof limits');
  const taskCount = eligibility.length;
  let work = 0,
    peakStates = 1,
    componentCount = 0;
  const budget = () => ({
    status: 'budget-exceeded' as const,
    dimension: null,
    work,
    peakStates,
    components: componentCount,
  });
  const charge = (n = 1) => {
    if (n > maxWork - work) return false;
    work += n;
    return true;
  };
  if (!charge(taskCount * agentCount)) return budget();
  const edges: number[][] = [],
    reverse = Array.from({ length: agentCount }, () => [] as number[]);
  for (let t = 0; t < taskCount; t++) {
    const row = eligibility[t]!;
    if (row.length !== agentCount || Array.from(row).some((v) => typeof v !== 'boolean'))
      throw new RangeError('Malformed eligibility matrix');
    const list: number[] = [];
    for (let a = 0; a < agentCount; a++)
      if (row[a]) {
        list.push(a);
        reverse[a]!.push(t);
      }
    if (list.length === 0)
      return {
        status: 'infeasible',
        dimension: null,
        work,
        peakStates,
        components: componentCount,
      };
    edges.push(list);
  }
  if (taskCount === 0) return { status: 'exact', dimension: 1, work, peakStates, components: 0 };
  // Charge the actual matching preflight upper envelope, not just the
  // initial matrix scan. A budget failure exposes no exact dimension.
  const matchingCost = taskCount * agentCount * Math.max(1, taskCount);
  if (!charge(matchingCost)) return budget();
  const tasks = Array.from({ length: taskCount }, (_, i) => i),
    agents = Array.from({ length: agentCount }, (_, i) => i);
  if (
    selectPriorityFeasibleBatch(tasks, agents, taskCount, (t, a) => eligibility[t]![a]!).selected
      .length !== taskCount
  )
    return { status: 'infeasible', dimension: null, work, peakStates, components: componentCount };
  const seenTasks = new Set<number>(),
    seenAgents = new Set<number>();
  const components: Array<{ tasks: number[]; agents: number[] }> = [];
  for (let t = 0; t < taskCount; t++) {
    if (seenTasks.has(t)) continue;
    const component = { tasks: [t], agents: [] as number[] };
    seenTasks.add(t);
    // Array iteration visits tasks appended by the alternating adjacency walk.
    for (const here of component.tasks) {
      for (const a of edges[here]!) {
        if (!charge()) return budget();
        if (seenAgents.has(a)) continue;
        seenAgents.add(a);
        component.agents.push(a);
        for (const next of reverse[a]!) {
          if (!charge()) return budget();
          if (!seenTasks.has(next)) {
            seenTasks.add(next);
            component.tasks.push(next);
          }
        }
      }
    }
    components.push(component);
    componentCount++;
  }
  const ceiling = BigInt(cap) + 1n,
    min = (a: bigint, b: bigint) => (a < b ? a : b);
  let product = 1n;
  for (const component of components) {
    // Degree-one and disconnected exact factors are important in scheduling
    // specializations. Wider coupled subset state spaces explicitly defer.
    if (component.tasks.length === 1) {
      product = min(ceiling, product * BigInt(component.agents.length));
    } else {
      if (component.agents.length > 24) return budget();
      const index = new Map(component.agents.map((a, i) => [a, 1n << BigInt(i)]));
      const rows = [...component.tasks].sort(
        (a, b) => edges[a]!.length - edges[b]!.length || a - b,
      );
      let states = new Map<bigint, bigint>([[0n, 1n]]);
      for (const t of rows) {
        const next = new Map<bigint, bigint>();
        for (const [used, count] of states)
          for (const a of edges[t]!) {
            if (!charge()) return budget();
            const b = index.get(a)!;
            if ((used & b) !== 0n) continue;
            const key = used | b,
              prior = next.get(key);
            if (prior === undefined) {
              if (next.size >= maxStates) return budget();
              next.set(key, count);
            } else next.set(key, min(ceiling, prior + count));
          }
        states = next;
        peakStates = Math.max(peakStates, states.size);
      }
      const count = [...states.values()].reduce((a, b) => min(ceiling, a + b), 0n);
      if (count === 0n) throw new Error('Eligibility count contradicts matched component');
      product = min(ceiling, product * count);
    }
    // The complete matching preflight proves all remaining components have
    // at least one assignment, so this is a sound global lower witness.
    if (product === ceiling)
      return {
        status: 'above-cap',
        dimension: cap + 1,
        work,
        peakStates,
        components: componentCount,
      };
  }
  return {
    status: 'exact',
    dimension: Number(product),
    work,
    peakStates,
    components: componentCount,
  };
}
