import {
  propagateJobShopWindows,
  validateJobShopSchedule,
  type JobShopOperation,
} from '../core/job-shop-windows.js';
export interface JobShopDisjunctiveProofRequest {
  readonly operations: readonly JobShopOperation[];
  readonly horizon: number;
  readonly maximumNodes: number;
  readonly maximumWork: number;
  readonly maximumEnergyChecks?: number;
}
type Edge = readonly [number, number];
export type JobShopDisjunctiveProofNode =
  | {
      readonly kind: 'branch';
      readonly first: number;
      readonly second: number;
      readonly forwardChild: number;
      readonly reverseChild: number;
    }
  | { readonly kind: 'critical-path'; readonly vertices: readonly number[] }
  | { readonly kind: 'precedence-cycle'; readonly vertices: readonly number[] }
  | { readonly kind: 'resource-load'; readonly resource: string }
  | {
      readonly kind: 'mandatory-window-overload';
      readonly resource: string;
      readonly start: number;
      readonly end: number;
      readonly mandatoryUnits: number;
    };
/** Produce a replayable exact bounded disjunctive infeasibility tree.
 * Every branch exhausts the two permissible resource orders; every leaf
 * has an explicit directed cycle, excessive weighted path, or resource load. */
export function certifyJobShopDisjunctiveProof(input: JobShopDisjunctiveProofRequest) {
  const r = structuredClone(input),
    ops = r.operations,
    n = ops.length,
    scope = 'bounded-classical-job-shop-disjunctive-infeasibility-tree' as const,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(n, 1, 64) ||
    !safe(r.horizon, 0, Number.MAX_SAFE_INTEGER) ||
    !safe(r.maximumNodes, 1, 100000) ||
    !safe(r.maximumWork, 1, 100000000) ||
    (r.maximumEnergyChecks !== undefined && !safe(r.maximumEnergyChecks, 0, 10000000))
  )
    throw new RangeError('Invalid bounded disjunctive proof request');
  propagateJobShopWindows(ops, r.horizon); // Validate original input and DAG.
  const ids = new Map(ops.map((x, i) => [x.id, i])),
    base: Edge[] = ops.flatMap((x, i) =>
      [...new Set(x.after)].map((id) => [ids.get(id)!, i] as const),
    ),
    conflicts: Edge[] = [];
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++)
      if (ops[i]!.resource === ops[j]!.resource) conflicts.push([i, j]);
  const loads = new Map<string, number>();
  for (const x of ops) loads.set(x.resource, (loads.get(x.resource) ?? 0) + x.duration);
  const overload = [...loads].find(([, load]) => load > r.horizon);
  if (overload)
    return {
      status: 'certified-infeasible-job-shop-disjunctive-tree' as const,
      scope,
      certificate: {
        nodes: [{ kind: 'resource-load' as const, resource: overload[0] }],
        horizon: r.horizon,
        hardwareExecuted: false as const,
      },
    };
  const nodes: Array<JobShopDisjunctiveProofNode | null> = [null],
    stack = [{ index: 0, edges: base }];
  let work = 0,
    energyChecks = 0;
  function relax(edges: Edge[]) {
    const adj = Array.from({ length: n }, () => [] as number[]),
      degree = Array<number>(n).fill(0),
      starts = Array<number>(n).fill(0),
      parent = Array<number>(n).fill(-1);
    for (const [u, v] of edges) {
      adj[u]!.push(v);
      degree[v] = degree[v]! + 1;
    }
    const queue = degree.flatMap((x, i) => (x === 0 ? [i] : []));
    for (const u of queue) {
      const end = starts[u]! + ops[u]!.duration;
      if (end > r.horizon) {
        const vertices = [];
        let x = u;
        while (x >= 0) {
          vertices.push(x);
          x = parent[x]!;
        }
        return { kind: 'critical-path' as const, vertices: vertices.reverse() };
      }
      for (const v of adj[u]!) {
        if (end > starts[v]!) {
          starts[v] = end;
          parent[v] = u;
        }
        degree[v] = degree[v]! - 1;
        if (degree[v] === 0) queue.push(v);
      }
    }
    if (queue.length !== n) {
      const colors = Array<number>(n).fill(0),
        path: number[] = [];
      function cycle(u: number): number[] | null {
        colors[u] = 1;
        path.push(u);
        for (const v of adj[u]!) {
          if (colors[v] === 1) return path.slice(path.indexOf(v));
          if (colors[v] === 0) {
            const found = cycle(v);
            if (found) return found;
          }
        }
        path.pop();
        colors[u] = 2;
        return null;
      }
      for (let i = 0; i < n; i++)
        if (colors[i] === 0) {
          const found = cycle(i);
          if (found) return { kind: 'precedence-cycle' as const, vertices: found };
        }
      throw new Error('Non-DAG relaxation missing directed cycle');
    }
    const latest = ops.map((x) => r.horizon - x.duration);
    for (let i = queue.length - 1; i >= 0; i--) {
      const u = queue[i]!;
      for (const v of adj[u]!) latest[u] = Math.min(latest[u]!, latest[v]! - ops[u]!.duration);
    }
    return { kind: 'relaxed' as const, starts, latest };
  }
  while (stack.length) {
    const current = stack.pop()!;
    work += n + 3 * current.edges.length + conflicts.length;
    if (work > r.maximumWork)
      return {
        status: 'job-shop-disjunctive-proof-work-withheld' as const,
        scope,
        certificate: null,
      };
    const x = relax(current.edges);
    if (x.kind !== 'relaxed') {
      nodes[current.index] = x;
      continue;
    }
    // Optional proof-producing interval energy cuts. Exhausting the cut
    // budget merely disables this pruning; branch completeness is unchanged.
    let overloadNode: JobShopDisjunctiveProofNode | null = null;
    const cap = r.maximumEnergyChecks ?? 0;
    if (energyChecks < cap) {
      resources: for (const resource of loads.keys()) {
        const members = ops.flatMap((op, i) => (op.resource === resource ? [i] : []));
        const endpoints = [
          ...new Set(members.flatMap((i) => [x.starts[i]!, x.latest[i]! + ops[i]!.duration])),
        ].sort((a, b) => a - b);
        for (const start of endpoints)
          for (const end of endpoints) {
            if (end <= start) continue;
            if (energyChecks === cap) break resources;
            energyChecks++;
            work += members.length + 1;
            if (work > r.maximumWork)
              return {
                status: 'job-shop-disjunctive-proof-work-withheld' as const,
                scope,
                certificate: null,
              };
            let mandatory = 0;
            for (const i of members) {
              const d = ops[i]!.duration,
                overlap = (s: number) => Math.max(0, Math.min(s + d, end) - Math.max(s, start));
              mandatory += Math.min(overlap(x.starts[i]!), overlap(x.latest[i]!));
            }
            if (mandatory > end - start) {
              overloadNode = {
                kind: 'mandatory-window-overload',
                resource,
                start,
                end,
                mandatoryUnits: mandatory,
              };
              break resources;
            }
          }
      }
    }
    if (overloadNode) {
      nodes[current.index] = overloadNode;
      continue;
    }
    let chosen: Edge | null = null,
      overlap = 0;
    for (const [i, j] of conflicts) {
      const v =
        Math.min(x.starts[i]! + ops[i]!.duration, x.starts[j]! + ops[j]!.duration) -
        Math.max(x.starts[i]!, x.starts[j]!);
      if (v > overlap) {
        overlap = v;
        chosen = [i, j];
      }
    }
    if (!chosen) {
      const starts = ops.map((op, i) => ({ id: op.id, start: x.starts[i]! }));
      if (
        validateJobShopSchedule(ops, new Map(starts.map((x) => [x.id, x.start])), r.horizon) ===
        null
      )
        throw new Error('Disjunctive schedule witness fails independent validation');
      return {
        status: 'certified-feasible-job-shop-disjunctive-schedule' as const,
        scope,
        certificate: { starts, horizon: r.horizon, hardwareExecuted: false as const },
      };
    }
    if (nodes.length + 2 > r.maximumNodes)
      return {
        status: 'job-shop-disjunctive-proof-node-cap-withheld' as const,
        scope,
        certificate: null,
      };
    const [i, j] = chosen,
      forwardChild = nodes.length,
      reverseChild = nodes.length + 1;
    nodes[current.index] = { kind: 'branch', first: i, second: j, forwardChild, reverseChild };
    nodes.push(null, null);
    stack.push(
      { index: reverseChild, edges: [...current.edges, [j, i]] },
      { index: forwardChild, edges: [...current.edges, [i, j]] },
    );
  }
  if (nodes.some((x) => x === null)) throw new Error('Incomplete disjunctive proof tree');
  return {
    status: 'certified-infeasible-job-shop-disjunctive-tree' as const,
    scope,
    certificate: {
      nodes: nodes.map((x) => x!),
      horizon: r.horizon,
      hardwareExecuted: false as const,
    },
  };
}
