import {
  defaultPenalties,
  toIsing,
  decodeCouplingKey,
  type AssignmentProblem,
} from '../quantum-optimizer.js';
import { encodeSapiQpIsing } from './sapi-qp-codec.js';
import type { DWaveStructuredTarget } from './dwave-backend.js';

/** A distinct one-task/two-agent fixture with a real nonzero one-hot
 * coupling. Native link smoke is not a substitute for the 3×5 benchmark. */
export function createStructuredLinkSmokeProblem(): AssignmentProblem {
  const problem: AssignmentProblem = {
    taskIds: ['smoke-task'],
    agentIds: ['smoke-a', 'smoke-b'],
    weights: [[0.75, 0.25]],
    ineligible: [[false, false]],
    couplings: new Map(),
    penaltyOneHot: 0,
    penaltyCapacity: 0,
  };
  const penalty = defaultPenalties(problem);
  problem.penaltyOneHot = penalty.oneHot;
  problem.penaltyCapacity = penalty.capacity;
  return problem;
}

/** Reuse the actual structured wire encoder and require the caller's
 * explicitly declared two-variable working-edge mapping. No network I/O. */
export function prepareStructuredLinkSmoke(target: DWaveStructuredTarget) {
  const problem = createStructuredLinkSmokeProblem(),
    ising = toIsing(problem);
  const quadratic = [...ising.J].map(([key, coefficient]) => {
    const { q1, q2 } = decodeCouplingKey(key, ising.nqubits);
    return { left: q1, right: q2, coefficient };
  });
  if (ising.nqubits !== 2 || quadratic.filter((q) => q.coefficient !== 0).length !== 1)
    throw new Error('Link smoke fixture must contain exactly one physical coupling requirement');
  const wire = encodeSapiQpIsing({
    topology: target.topology,
    logicalToPhysical: target.logicalToPhysical,
    linear: ising.h,
    quadratic,
  });
  return {
    problem,
    wire,
    scope: 'two-variable-declared-working-edge-smoke-not-3x5-benchmark' as const,
  };
}
