import {
  propagateJobShopWindows,
  validateJobShopSchedule,
  type JobShopOperation,
} from '../core/job-shop-windows.js';

type Edge = readonly [number, number];
export type ExactJobShopFeasibility =
  | {
      readonly status: 'feasible';
      readonly starts: ReadonlyMap<string, number>;
      readonly nodes: number;
    }
  | { readonly status: 'infeasible'; readonly nodes: number }
  | { readonly status: 'budget-exhausted'; readonly nodes: number };

/**
 * Bounded disjunctive branch search. A precedence-only earliest-start schedule
 * is a lower-bound relaxation. Every overlapping unary-resource pair must be
 * oriented one way or the other in any feasible schedule. Only exhausting both
 * branches (or proving a precedence/horizon contradiction) establishes infeasibility.
 * This is a classical correctness reference, not a quantum scheduler.
 */
export function exactJobShopFeasibility(
  operations: readonly JobShopOperation[],
  horizon: number,
  maxNodes: number,
): ExactJobShopFeasibility {
  if (
    operations.length > 64 ||
    !Number.isSafeInteger(maxNodes) ||
    maxNodes < 0 ||
    maxNodes > 100_000
  )
    throw new RangeError('Job-shop exact search exceeds its declared size or node budget');
  if (propagateJobShopWindows(operations, horizon).status === 'infeasible')
    return { status: 'infeasible', nodes: 0 };
  const n = operations.length;
  const indexes = new Map(operations.map((op, i) => [op.id, i]));
  const durations = operations.map((op) => op.duration);
  const precedence: Edge[] = [];
  const conflicts: Edge[] = [];
  for (const [i, op] of operations.entries()) {
    for (const parent of new Set(op.after)) precedence.push([indexes.get(parent)!, i]);
    for (let j = i + 1; j < n; j++)
      if (op.resource === operations[j]!.resource) conflicts.push([i, j]);
  }
  function relax(edges: readonly Edge[]): number[] | null {
    const indegree = new Array<number>(n).fill(0);
    const next = Array.from({ length: n }, () => [] as number[]);
    for (const [i, j] of edges) {
      next[i]!.push(j);
      indegree[j]!++;
    }
    const starts = new Array<number>(n).fill(0);
    const ready = indegree.flatMap((d, i) => (d === 0 ? [i] : []));
    // The queue grows as nodes become ready.
    // eslint-disable-next-line @typescript-eslint/prefer-for-of
    for (let head = 0; head < ready.length; head++) {
      const i = ready[head]!;
      if (starts[i]! > horizon - durations[i]!) return null;
      const end = starts[i]! + durations[i]!;
      for (const j of next[i]!) {
        starts[j] = Math.max(starts[j]!, end);
        indegree[j]!--;
        if (indegree[j] === 0) ready.push(j);
      }
    }
    return ready.length === n ? starts : null;
  }
  // Compact DFS stack: each search branch adds one directed precedence edge.
  const stack: Edge[][] = [precedence];
  let nodes = 0;
  while (stack.length > 0) {
    if (nodes === maxNodes) return { status: 'budget-exhausted', nodes };
    const edges = stack.pop()!;
    nodes++;
    const starts = relax(edges);
    if (starts === null) continue;
    let pair: Edge | undefined,
      largest = 0;
    for (const [i, j] of conflicts) {
      const overlap =
        Math.min(starts[i]! + durations[i]!, starts[j]! + durations[j]!) -
        Math.max(starts[i]!, starts[j]!);
      if (overlap > largest) {
        largest = overlap;
        pair = [i, j];
      }
    }
    if (!pair) {
      const witness = new Map(operations.map((op, i) => [op.id, starts[i]!]));
      if (validateJobShopSchedule(operations, witness, horizon) === null)
        throw new Error('Exact job-shop witness failed independent validation');
      return { status: 'feasible', starts: witness, nodes };
    }
    const [i, j] = pair;
    stack.push([...edges, [j, i]], [...edges, [i, j]]);
  }
  return { status: 'infeasible', nodes };
}

export interface ExactJobShopOptimization {
  readonly status: 'optimal' | 'budget-exhausted';
  readonly starts: ReadonlyMap<string, number>;
  readonly lowerBound: number;
  readonly makespan: number;
  readonly horizonChecks: number;
  readonly nodes: number;
}
/** Monotone exact feasibility bisection. An unknown search never strengthens
 * the lower bound, and the last independently verified incumbent survives. */
export function optimizeExactJobShopMakespan(
  operations: readonly JobShopOperation[],
  initial: ReadonlyMap<string, number>,
  maxNodes: number,
  maxHorizonChecks: number,
): ExactJobShopOptimization {
  if (
    operations.length > 64 ||
    !Number.isSafeInteger(maxNodes) ||
    maxNodes < 0 ||
    maxNodes > 100_000 ||
    !Number.isSafeInteger(maxHorizonChecks) ||
    maxHorizonChecks < 0 ||
    maxHorizonChecks > 64
  )
    throw new RangeError('Invalid bounded job-shop optimization budget');
  let starts = new Map(initial);
  const first = validateJobShopSchedule(operations, starts, Number.MAX_SAFE_INTEGER);
  if (first === null) throw new RangeError('Exact job-shop optimization needs a feasible seed');
  let makespan = first,
    lowerBound = propagateJobShopWindows(operations, makespan).lowerBound;
  let horizonChecks = 0,
    nodes = 0;
  const result = (status: ExactJobShopOptimization['status']): ExactJobShopOptimization => ({
    status,
    starts,
    lowerBound,
    makespan,
    horizonChecks,
    nodes,
  });
  while (lowerBound < makespan && horizonChecks < maxHorizonChecks && nodes < maxNodes) {
    const horizon = lowerBound + Math.floor((makespan - lowerBound) / 2);
    const check = exactJobShopFeasibility(operations, horizon, maxNodes - nodes);
    horizonChecks++;
    nodes += check.nodes;
    if (check.status === 'budget-exhausted') return result('budget-exhausted');
    if (check.status === 'infeasible') {
      lowerBound = horizon + 1;
      continue;
    }
    const verified = validateJobShopSchedule(operations, check.starts, horizon);
    if (verified === null || verified < lowerBound)
      throw new Error('Exact bisection contradicted feasible witness or lower bound');
    starts = new Map(check.starts);
    makespan = verified;
  }
  return result(lowerBound === makespan ? 'optimal' : 'budget-exhausted');
}
