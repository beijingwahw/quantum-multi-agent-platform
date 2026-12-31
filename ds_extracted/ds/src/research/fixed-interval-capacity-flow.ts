import { createHash } from 'node:crypto';
export interface FixedIntervalTask {
  readonly id: string;
  readonly start: number;
  readonly end: number;
  readonly value: number;
}
export interface FixedIntervalCapacityRequest {
  readonly tasks: readonly FixedIntervalTask[];
  readonly resources: number;
  readonly maxWork: number;
}
type Edge = { to: number; rev: number; capacity: number; cost: bigint; flow: number };
type Arc = {
  from: number;
  to: number;
  capacity: number;
  cost: bigint;
  edge: Edge;
  taskId: string | null;
};
/** Exact finite integer min-cost flow on the interval timeline. K source
 * to sink units represent interchangeable unary resource tracks. A final
 * feasible residual potential certifies no improving negative-cost cycle. */
export function optimizeFixedIntervalCapacity(input: FixedIntervalCapacityRequest) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (!safe(r.resources, 1, 64) || !safe(r.tasks.length, 1, 512) || !safe(r.maxWork, 1, 20000000))
    throw new RangeError('Invalid bounded fixed-interval capacity model');
  const seen = new Set<string>();
  for (const t of r.tasks) {
    if (
      typeof t.id !== 'string' ||
      !t.id.trim() ||
      t.id.length > 256 ||
      seen.has(t.id) ||
      !Number.isSafeInteger(t.start) ||
      t.start < 0 ||
      !Number.isSafeInteger(t.end) ||
      t.end <= t.start ||
      !Number.isSafeInteger(t.value)
    )
      throw new RangeError('Invalid or duplicate fixed interval task');
    seen.add(t.id);
  }
  const times = [...new Set(r.tasks.flatMap((t) => [t.start, t.end]))].sort((a, b) => a - b),
    index = new Map(times.map((t, i) => [t, i])),
    N = times.length;
  const graph = Array.from({ length: N }, () => [] as Edge[]),
    arcs: Arc[] = [];
  function add(from: number, to: number, capacity: number, cost: bigint, taskId: string | null) {
    const f: Edge = { to, rev: graph[to]!.length, capacity, cost, flow: 0 },
      b: Edge = { to: from, rev: graph[from]!.length, capacity: 0, cost: -cost, flow: 0 };
    graph[from]!.push(f);
    graph[to]!.push(b);
    arcs.push({ from, to, capacity, cost, edge: f, taskId });
  }
  for (let i = 0; i < N - 1; i++) add(i, i + 1, r.resources, 0n, null);
  for (const t of r.tasks) add(index.get(t.start)!, index.get(t.end)!, 1, -BigInt(t.value), t.id);
  let work = 0;
  class Exhausted extends Error {}
  const charge = () => {
    if (work === r.maxWork) throw new Exhausted();
    work++;
  };
  const scope =
    'exact-homogeneous-resource-fixed-interval-integer-min-cost-flow-not-quantum-speedup' as const;
  try {
    function shortest(source: number | null) {
      const d: Array<bigint | null> = Array<bigint | null>(N).fill(source === null ? 0n : null);
      if (source !== null) d[source] = 0n;
      const parent: Array<{ from: number; edge: number } | null> = Array<{
        from: number;
        edge: number;
      } | null>(N).fill(null);
      for (let iteration = 0; iteration < N; iteration++) {
        let changed = false;
        for (let u = 0; u < N; u++) {
          const current = d[u] ?? null;
          if (current === null) continue;
          for (const [i, e] of graph[u]!.entries()) {
            charge();
            if (e.capacity - e.flow <= 0) continue;
            const candidate = current + e.cost,
              old = d[e.to] ?? null;
            if (old === null || candidate < old) {
              d[e.to] = candidate;
              parent[e.to] = { from: u, edge: i };
              changed = true;
            }
          }
        }
        if (!changed) return { d, parent };
        if (iteration === N - 1) throw new Error('Unexpected improving residual negative cycle');
      }
      throw new Error('Shortest path iteration invariant');
    }
    let sent = 0,
      totalCost = 0n;
    while (sent < r.resources) {
      const s = shortest(0),
        path: Array<{ from: number; edge: number }> = [];
      let node = N - 1,
        bottleneck = r.resources - sent;
      while (node !== 0) {
        const edge = s.parent[node];
        if (!edge || path.length >= N)
          throw new Error('Incomplete or cyclic timeline augmenting path');
        path.push(edge);
        const e = graph[edge.from]![edge.edge]!;
        bottleneck = Math.min(bottleneck, e.capacity - e.flow);
        node = edge.from;
      }
      if (bottleneck < 1 || s.d[N - 1] === null)
        throw new Error('Invalid timeline augment bottleneck');
      for (const a of path) {
        const e = graph[a.from]![a.edge]!;
        e.flow += bottleneck;
        graph[e.to]![e.rev]!.flow -= bottleneck;
        totalCost += BigInt(bottleneck) * e.cost;
      }
      sent += bottleneck;
    }
    const potentials = shortest(null).d.map((v) => v!);
    for (let u = 0; u < N; u++)
      for (const e of graph[u]!) {
        charge();
        if (e.capacity - e.flow > 0 && e.cost + potentials[u]! - potentials[e.to]! < 0n)
          throw new Error('Residual potential proof failed');
      }
    const selected = new Set(
        arcs.filter((a) => a.taskId !== null && a.edge.flow === 1).map((a) => a.taskId!),
      ),
      available = Array<number>(r.resources).fill(0);
    const assignments = [];
    for (const t of r.tasks
      .filter((t) => selected.has(t.id))
      .sort((a, b) => a.start - b.start || a.end - b.end || (a.id < b.id ? -1 : 1))) {
      const resource = available.findIndex((end) => end <= t.start);
      if (resource < 0) throw new Error('Timeline flow did not color onto declared resources');
      available[resource] = t.end;
      assignments.push({ taskId: t.id, resource, start: t.start, end: t.end });
    }
    const value = r.tasks
      .filter((t) => selected.has(t.id))
      .reduce((sum, t) => sum + BigInt(t.value), 0n);
    if (value !== -totalCost) throw new Error('Timeline flow objective witness mismatch');
    return {
      status: 'certified-optimal' as const,
      scope,
      certificate: {
        modelDigest: createHash('sha256')
          .update(JSON.stringify([r.tasks, r.resources]))
          .digest('hex'),
        times,
        resources: r.resources,
        objectiveValue: value.toString(),
        assignments,
        arcs: arcs.map((a) => ({
          from: a.from,
          to: a.to,
          capacity: a.capacity,
          flow: a.edge.flow,
          cost: a.cost.toString(),
          taskId: a.taskId,
        })),
        potentials: potentials.map((x) => x.toString()),
        work,
        quantumAdvantageClaimAllowed: false as const,
      },
    };
  } catch (e) {
    if (e instanceof Exhausted)
      return { status: 'work-budget-exhausted' as const, scope, certificate: null };
    throw e;
  }
}
