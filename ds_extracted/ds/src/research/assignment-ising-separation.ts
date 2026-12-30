import { createHash } from 'node:crypto';
import {
  toIsing,
  decodeCouplingKey,
  decodeAssignment,
  isValidAssignment,
  type AssignmentProblem,
} from '../core/quantum-optimizer.js';
import { exactQpuWelfareModel } from '../core/qpu/exact-assignment-welfare.js';
import { exactBinary64Units } from '../utils/exact-binary64.js';
import { prepareAssignmentQuboMilp } from './assignment-qubo-milp-evidence.js';
export interface AssignmentIsingSeparationRequest {
  readonly additiveTolerance: number;
  readonly maxStates: number;
}
/** Exact dyadic census of the actual rounded host Ising conversion.
 * The QUBO margin alone does not certify the rounded spin polynomial or
 * preservation of the exact hard-welfare optimum. Constant energy drift
 * is removed when reporting relative alignment error. No analog device
 * coefficient accuracy or sampling claim is inferred.
 */
export function certifyAssignmentIsingSeparation(
  problem: AssignmentProblem,
  r: AssignmentIsingSeparationRequest,
  checkpoint?: () => void,
) {
  if (checkpoint !== undefined) {
    problem = structuredClone(problem);
    r = { ...r };
  }
  if (
    !Number.isFinite(r.additiveTolerance) ||
    r.additiveTolerance < 0 ||
    r.additiveTolerance > 1e12 ||
    !Number.isSafeInteger(r.maxStates) ||
    r.maxStates < 1 ||
    r.maxStates > 65536
  )
    throw new RangeError('Invalid Ising separation census budget');
  checkpoint?.();
  const q = prepareAssignmentQuboMilp(problem),
    ising = toIsing(problem),
    n = ising.nqubits,
    m = problem.taskIds.length,
    a = problem.agentIds.length;
  const states = n <= 16 ? 1 << n : Infinity;
  const fail = (status: 'budget-exhausted' | 'hard-infeasible', visited: number) => ({
    status,
    statesVisited: visited,
    isingModelDigest: null,
    marginNumerator: null,
    allNearGroundHardFeasible: null,
    allFeasibleGroundStatesHardOptimal: null,
    relativeEnergyErrorMaxNumerator: null,
  });
  if (
    states > r.maxStates ||
    states * (2 * n + ising.J.size + q.quadratic.length + problem.couplings.size + 1) > 5_000_000
  )
    return fail('budget-exhausted', 0);
  const H = ising.h.map(exactBinary64Units),
    J = [...ising.J].map(([key, v]) => ({
      ...decodeCouplingKey(key, n),
      units: exactBinary64Units(v),
    }));
  const offset = exactBinary64Units(ising.offset),
    qOffset = exactBinary64Units(q.offset),
    qLinear = q.linear.map(exactBinary64Units),
    qEdges = q.quadratic.map((e) => ({ ...e, units: exactBinary64Units(e.coefficient) }));
  const modelDigest = createHash('sha256')
    .update(
      JSON.stringify({
        n,
        h: H.map(String),
        J: J.map((e) => [e.q1, e.q2, e.units.toString()]),
        offset: offset.toString(),
      }),
    )
    .digest('hex');
  const hard = exactQpuWelfareModel(problem);
  let valid: bigint | null = null,
    invalid: bigint | null = null,
    bestWelfare: bigint | null = null,
    minimumGroundWelfare: bigint | null = null,
    validCount = 0,
    anchor = 0n,
    error = 0n;
  for (let mask = 0; mask < states; mask++) {
    if ((mask & 255) === 0) checkpoint?.();
    const spin = (i: number) => (mask & (1 << i) ? -1n : 1n);
    let energy = offset,
      qe = qOffset;
    for (let i = 0; i < n; i++) {
      energy += H[i]! * spin(i);
      if (mask & (1 << i)) qe += qLinear[i]!;
    }
    for (const e of J) energy += e.units * spin(e.q1) * spin(e.q2);
    for (const e of qEdges) if (mask & (1 << e.left) && mask & (1 << e.right)) qe += e.units;
    const delta = energy - qe;
    if (mask === 0) anchor = delta;
    const relative = delta - anchor,
      absolute = relative < 0n ? -relative : relative;
    if (absolute > error) error = absolute;
    const assignment = decodeAssignment(mask, m, a);
    if (!isValidAssignment(problem, assignment)) {
      if (invalid === null || energy < invalid) invalid = energy;
      continue;
    }
    validCount++;
    const welfare = hard.score(assignment);
    if (bestWelfare === null || welfare > bestWelfare) bestWelfare = welfare;
    if (valid === null || energy < valid) {
      valid = energy;
      minimumGroundWelfare = welfare;
    } else if (
      energy === valid &&
      (minimumGroundWelfare === null || welfare < minimumGroundWelfare)
    )
      minimumGroundWelfare = welfare;
  }
  checkpoint?.();
  if (valid === null || bestWelfare === null || minimumGroundWelfare === null)
    return fail('hard-infeasible', states);
  const gap = invalid === null ? null : invalid - valid;
  return {
    status: 'complete' as const,
    statesVisited: states,
    feasibleStates: validCount,
    isingModelDigest: modelDigest,
    marginNumerator: gap?.toString() ?? null,
    allNearGroundHardFeasible: gap === null || gap > exactBinary64Units(r.additiveTolerance),
    allFeasibleGroundStatesHardOptimal: minimumGroundWelfare === bestWelfare,
    relativeEnergyErrorMaxNumerator: error.toString(),
    exponent2: -1074,
    scope: 'exact-rounded-host-ising-polynomial-census-not-device-programming' as const,
  };
}
