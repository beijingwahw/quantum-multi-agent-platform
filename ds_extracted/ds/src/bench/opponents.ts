/**
 * QuantumSched-Bench — the unified solver interface and the opponents
 * (GENESIS 目标 A). One interface carries the quantum engines and the
 * classical opponents into the same matrix; the referee is always
 * brute-force enumeration, never another solver; welfare is recomputed by
 * the ONE accounting function — no solver's self-report ever reaches a table.
 *
 * Classical opponents (the task book's three, plus greedy alone for the
 * gradient): Hungarian (the platform's O(n³) baseline), greedy,
 * greedy + local search, and simulated annealing — each independently
 * checked against brute force on small instances in the test suite
 * (对拍, the task book's own requirement).
 */
import type { AssignmentProblem } from '../core/quantum-optimizer.js';
import { hungarianAssignment, localSearchAssignment } from '../core/classical-baselines.js';
import {
  annealSolve,
  bruteForceOptimum,
  qaoaSolve,
  isValidAssignment,
  validateAssignmentProblem,
} from '../core/quantum-optimizer.js';
import { annealSolveSubspace, buildSubspaceModel } from '../core/subspace-optimizer.js';
import { QuantumEngineError } from '../utils/errors.js';
import { benchRng } from './generator.js';
import { exactQpuWelfareModel } from '../core/qpu/exact-assignment-welfare.js';
import { roundExactBinary64Units } from '../utils/exact-binary64.js';
import {
  solveHardQuadraticAssignmentBound,
  type HardQuadraticAssignmentOptions,
} from '../research/hard-quadratic-assignment-bound.js';

export interface BenchSolution {
  /** assignment[t] = agent index, or -1 if unassigned */
  readonly assignment: readonly number[];
  /** wall time in ms (informational; not a claim) */
  readonly ms: number;
}

export interface BenchSolver {
  readonly id: string;
  readonly kind: 'classical' | 'quantum';
  /** solvers above the full-space qubit cap are SKIPPED — a visible cell with a reason, never a dropped one */
  readonly maxQubits?: number;
  readonly solve: (problem: AssignmentProblem) => BenchSolution;
}

function flatCouplingKey(q1: number, q2: number, nqubits: number): number {
  const lo = Math.min(q1, q2);
  const hi = Math.max(q1, q2);
  return lo * nqubits + hi;
}

/**
 * The one welfare accounting: weights of assigned pairs + coupling bonuses,
 * mirroring bruteForceOptimum's own summation.
 */
export function assignmentWelfare(
  problem: AssignmentProblem,
  assignment: readonly number[],
): number {
  const m = problem.taskIds.length;
  const n = problem.agentIds.length;
  const nq = m * n;
  let welfare = 0;
  for (let t = 0; t < m; t++) {
    const a = assignment[t];
    if (a === undefined || a < 0) continue;
    welfare += problem.weights[t]![a]!;
    for (let t2 = 0; t2 < t; t2++) {
      const a2 = assignment[t2];
      if (a2 === undefined || a2 < 0) continue;
      welfare += problem.couplings.get(flatCouplingKey(t2 * n + a2, t * n + a, nq)) ?? 0;
    }
  }
  return welfare;
}

/** Hungarian — the platform's O(n³) linear-track baseline. */
export const hungarianOpponent: BenchSolver = {
  id: 'hungarian',
  kind: 'classical',
  solve: (p) => ({ assignment: hungarianAssignment(p.weights, p.ineligible), ms: 0 }),
};

/** Greedy: tasks in order, each takes its best free agent. */
export const greedyOpponent: BenchSolver = {
  id: 'greedy',
  kind: 'classical',
  solve: (p) => ({ assignment: greedyAssignment(p), ms: 0 }),
};

/** Greedy + the platform's local search (improvement passes). */
export const greedyLocalSearchOpponent: BenchSolver = {
  id: 'greedy+local-search',
  kind: 'classical',
  solve: (p) => ({ assignment: localSearchAssignment(p), ms: 0 }),
};

/** The greedy starting assignment (also SA's start). */
export function greedyAssignment(p: AssignmentProblem): number[] {
  const m = p.taskIds.length;
  const used = new Set<number>();
  const assignment = new Array<number>(m).fill(-1);
  for (let t = 0; t < m; t++) {
    let best = -1;
    let bestW = -Infinity;
    for (let a = 0; a < p.agentIds.length; a++) {
      if (p.ineligible[t]![a]! || used.has(a)) continue;
      if (p.weights[t]![a]! > bestW) {
        bestW = p.weights[t]![a]!;
        best = a;
      }
    }
    if (best >= 0) {
      assignment[t] = best;
      used.add(best);
    }
  }
  return assignment;
}

/**
 * Feasible simulated annealing with reciprocal swaps as well as free-agent moves.
 * A greedy partial assignment is never compared to complete signed objectives.
 * The algorithm version is distinct from the archived single-move baseline.
 */
export function makeAnnealingOpponent(seed: number, iterations = 4000): BenchSolver {
  if (
    !Number.isSafeInteger(seed) ||
    !Number.isSafeInteger(iterations) ||
    iterations < 0 ||
    iterations > 1000000
  )
    throw new QuantumEngineError('Invalid annealing seed or iteration budget');
  return {
    id: 'simulated-annealing-swap-v2',
    kind: 'classical',
    solve: (p) => {
      validateAssignmentProblem(p);
      const m = p.taskIds.length,
        n = p.agentIds.length;
      const rng = benchRng(seed);
      let current = greedyAssignment(p);
      if (!isValidAssignment(p, current)) current = hungarianAssignment(p.weights, p.ineligible);
      if (!isValidAssignment(p, current))
        throw new QuantumEngineError('No feasible annealing starting assignment');
      if (m === 0) return { assignment: current, ms: 0 };
      const owner = new Map(current.map((a, t) => [a, t]));
      const model = exactQpuWelfareModel(p);
      let best = current.slice(),
        bestWelfare = model.score(best),
        curWelfare = bestWelfare;
      const T0 = 0.3,
        cooling = Math.pow(0.001 / T0, 1 / Math.max(1, iterations));
      for (let it = 0; it < iterations; it++) {
        const T = T0 * Math.pow(cooling, it);
        const t = Math.floor(rng() * m),
          from = current[t]!,
          to = Math.floor(rng() * n);
        if (from === to || p.ineligible[t]![to]!) continue;
        const other = owner.get(to);
        if (other !== undefined && p.ineligible[other]![from]!) continue;
        current[t] = to;
        if (other !== undefined) current[other] = from;
        const w = model.score(current),
          delta = w - curWelfare;
        // BigInt orders best-ever candidates exactly. Only the Metropolis
        // probability uses binary64; a negative overflow is a certain rejection.
        const d = delta >= 0n ? 0 : roundExactBinary64Units(delta, 1n);
        if (delta >= 0n || (d !== null && rng() < Math.exp(d / Math.max(T, 1e-12)))) {
          owner.set(to, t);
          if (other === undefined) owner.delete(from);
          else owner.set(from, other);
          curWelfare = w;
          if (w > bestWelfare) {
            bestWelfare = w;
            best = current.slice();
          }
        } else {
          current[t] = from;
          if (other !== undefined) current[other] = to;
        }
      }
      if (!isValidAssignment(p, best)) throw new QuantumEngineError('Invalid annealing incumbent');
      return { assignment: best, ms: 0 };
    },
  };
}

/** A bounded exact hard-quadratic opponent. The runner independently
 * scores the incumbent against its referee, including budget-exhausted cases.
 */
export function makeHardQuadraticOpponent(options: HardQuadraticAssignmentOptions): BenchSolver {
  const { maxNodes, maxWork } = options;
  return {
    id: `hard-quadratic-bnb-n${maxNodes}-w${maxWork}`,
    kind: 'classical',
    solve: (p) => {
      const result = solveHardQuadraticAssignmentBound(p, { maxNodes, maxWork });
      if (result.assignment === null)
        throw new QuantumEngineError('Hard quadratic reference has no admitted incumbent');
      return { assignment: result.assignment, ms: 0 };
    },
  };
}

/** The subspace exact engine — the battle record's holder. */
export const subspaceExactSolver: BenchSolver = {
  id: 'subspace-exact',
  kind: 'quantum',
  solve: (p) => {
    const model = buildSubspaceModel(p);
    if (model === null)
      throw new QuantumEngineError('subspace model build failed — instance over the dimension cap');
    return { assignment: annealSolveSubspace(model, { seed: 42 }).assignment, ms: 0 };
  },
};

/** Full-space QAOA at the benchmark example's own configuration (≤ 20 qubits). */
export const qaoaSolver: BenchSolver = {
  id: 'qaoa-full-space',
  kind: 'quantum',
  maxQubits: 20,
  solve: (p) => ({
    assignment: qaoaSolve(p, { layers: 4, restarts: 2, select: 'shots-best', shots: 512, seed: 42 })
      .assignment,
    ms: 0,
  }),
};

/** Full-space quantum annealing simulation (≤ 20 qubits). */
export const annealSolver: BenchSolver = {
  id: 'anneal-full-space',
  kind: 'quantum',
  maxQubits: 20,
  solve: (p) => ({ assignment: annealSolve(p, { seed: 42 }).assignment, ms: 0 }),
};

/** The default matrix: 4 classical opponents + 3 quantum engines. */
export function defaultSolvers(seed: number): BenchSolver[] {
  return [
    hungarianOpponent,
    greedyOpponent,
    greedyLocalSearchOpponent,
    makeAnnealingOpponent(seed),
    subspaceExactSolver,
    qaoaSolver,
    annealSolver,
  ];
}

/** The referee — brute-force enumeration only. */
export function referee(problem: AssignmentProblem): {
  welfare: number;
  assignment: readonly number[];
} {
  const r = bruteForceOptimum(problem);
  return { welfare: r.welfare, assignment: r.assignment };
}
