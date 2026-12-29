import { decodeCouplingKey, type AssignmentProblem } from '../quantum-optimizer.js';
import { exactBinary64Units, roundExactBinary64Units } from '../../utils/exact-binary64.js';
import { BackendError } from '../../utils/errors.js';
/** Independent model admission snapshot shared by QPU bridge and consensus. */
export function snapshotAssignmentProblem(input: AssignmentProblem): AssignmentProblem {
  return {
    taskIds: [...input.taskIds],
    agentIds: [...input.agentIds],
    weights: input.weights.map((row) => [...row]),
    ineligible: input.ineligible.map((row) => [...row]),
    couplings: new Map(input.couplings),
    penaltyOneHot: input.penaltyOneHot,
    penaltyCapacity: input.penaltyCapacity,
  };
}
export interface BoundedQpuEnumerationResult {
  complete: boolean;
  optimumUnits: bigint | null;
  incumbentUnits: bigint | null;
  feasibleAssignments: number;
  nodesVisited: number;
  work: number;
  reason: 'node-budget' | 'work-budget' | 'depth-bound' | null;
}
/** The admitted binary64 coefficients are exact dyadic rationals. */
export function exactQpuWelfareModel(input: AssignmentProblem) {
  const problem = snapshotAssignmentProblem(input);
  const m = problem.taskIds.length,
    n = problem.agentIds.length,
    weights = problem.weights.map((row) => row.map(exactBinary64Units));
  const couplings = Array.from(problem.couplings, ([key, value]) => {
    const { q1, q2 } = decodeCouplingKey(key, m * n);
    return {
      t1: Math.floor(q1 / n),
      a1: q1 % n,
      t2: Math.floor(q2 / n),
      a2: q2 % n,
      value: exactBinary64Units(value),
    };
  });
  const score = (assignment: readonly number[]) => {
    let sum = 0n;
    for (let t = 0; t < m; t++) sum += weights[t]![assignment[t]!]!;
    for (const j of couplings)
      if (assignment[j.t1] === j.a1 && assignment[j.t2] === j.a2) sum += j.value;
    return sum;
  };
  const smallOptimum = (): bigint | null => {
    let best: bigint | null = null;
    const assignment = Array<number>(m).fill(-1),
      used = new Uint8Array(n);
    const visit = (t: number) => {
      if (t === m) {
        const v = score(assignment);
        if (best === null || v > best) best = v;
        return;
      }
      for (let a = 0; a < n; a++)
        if (!problem.ineligible[t]![a] && used[a] === 0) {
          assignment[t] = a;
          used[a] = 1;
          visit(t + 1);
          used[a] = 0;
        }
    };
    // Caller restricts the exact path; never recurse over a large QPU instance.
    visit(0);
    return best;
  };
  /** Bound the exact hard-feasible census, not the 2^(m*n) bit space.
   * Exhaustion retains only an incumbent; it is never an optimum proof. */
  const boundedOptimum = (o: {
    maxNodes: number;
    maxWork: number;
  }): BoundedQpuEnumerationResult => {
    if (
      !Number.isSafeInteger(o.maxNodes) ||
      o.maxNodes < 1 ||
      o.maxNodes > 1_000_000 ||
      !Number.isSafeInteger(o.maxWork) ||
      o.maxWork < 1 ||
      o.maxWork > 20_000_000
    )
      throw new RangeError('Invalid exact QPU enumeration budget');
    let best: bigint | null = null,
      nodesVisited = 0,
      work = 0,
      feasibleAssignments = 0;
    let reason: 'node-budget' | 'work-budget' | 'depth-bound' | null =
      m > 512 ? 'depth-bound' : null;
    const assignment = Array<number>(m).fill(-1),
      used = new Uint8Array(n);
    const tick = (count = 1) => {
      if (count > o.maxWork - work) {
        reason = 'work-budget';
        return false;
      }
      work += count;
      return true;
    };
    const stopped = () => reason !== null;
    function visit(t: number): void {
      if (stopped()) return;
      if (nodesVisited >= o.maxNodes) {
        reason = 'node-budget';
        return;
      }
      nodesVisited++;
      if (t === m) {
        if (!tick(1 + m + couplings.length)) return;
        const v = score(assignment);
        feasibleAssignments++;
        if (best === null || v > best) best = v;
        return;
      }
      for (let a = 0; a < n; a++) {
        if (!tick()) return;
        if (!problem.ineligible[t]![a] && !used[a]) {
          used[a] = 1;
          assignment[t] = a;
          visit(t + 1);
          used[a] = 0;
          if (stopped()) return;
        }
      }
    }
    visit(0);
    return {
      complete: reason === null,
      optimumUnits: reason === null ? best : null,
      incumbentUnits: best,
      feasibleAssignments,
      nodesVisited,
      work,
      reason,
    };
  };
  return { score, smallOptimum, boundedOptimum };
}
/** Exact welfare of an actually applied partial assignment. Only legal
 * selected cells contribute; -1 is the explicit unapplied sentinel. */
export function exactPartialAssignmentWelfare(
  problem: AssignmentProblem,
  assignment: readonly number[],
): bigint {
  const m = problem.taskIds.length,
    n = problem.agentIds.length;
  if (assignment.length !== m) throw new BackendError('Partial assignment length mismatch');
  const used = new Set<number>();
  let sum = 0n;
  for (let t = 0; t < m; t++) {
    const a = assignment[t]!;
    if (a === -1) continue;
    if (!Number.isSafeInteger(a) || a < 0 || a >= n || problem.ineligible[t]![a] || used.has(a))
      throw new BackendError('Invalid applied partial assignment');
    used.add(a);
    sum += exactBinary64Units(problem.weights[t]![a]!);
  }
  for (const [key, value] of problem.couplings) {
    const { q1, q2 } = decodeCouplingKey(key, m * n);
    if (assignment[Math.floor(q1 / n)] === q1 % n && assignment[Math.floor(q2 / n)] === q2 % n)
      sum += exactBinary64Units(value);
  }
  return sum;
}
export function roundedQpuWelfare(units: bigint): number {
  const rounded = roundExactBinary64Units(units, 1n);
  if (rounded === null) throw new BackendError('Exact QPU welfare exceeds finite display range');
  return rounded;
}
export function exactQpuRatio(achieved: bigint, optimal: bigint): number | null {
  if (achieved > optimal)
    throw new BackendError('QPU welfare contradicts exact admitted reference');
  return optimal > 0n
    ? roundExactBinary64Units(achieved * (1n << 1074n), optimal)
    : achieved === optimal
      ? 1
      : 0;
}

/** Common total order for observed candidate evidence. */
export function compareExactQpuCandidates(
  a: { welfareUnits: bigint; count: number; assignment: readonly number[] },
  b: { welfareUnits: bigint; count: number; assignment: readonly number[] },
): number {
  if (a.welfareUnits !== b.welfareUnits) return a.welfareUnits > b.welfareUnits ? 1 : -1;
  if (a.count !== b.count) return a.count > b.count ? 1 : -1;
  for (let i = 0; i < Math.min(a.assignment.length, b.assignment.length); i++) {
    if (a.assignment[i] !== b.assignment[i]) return a.assignment[i]! < b.assignment[i]! ? 1 : -1;
  }
  return b.assignment.length - a.assignment.length;
}
