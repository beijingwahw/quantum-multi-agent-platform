import {
  decodeCouplingKey,
  isValidAssignment,
  toAssignmentQubo,
  type AssignmentProblem,
} from '../core/quantum-optimizer.js';
import {
  prepareAssignmentQuboMilp,
  evaluateAssignmentQuboBits,
} from './assignment-qubo-milp-evidence.js';
import {
  calibrateLexicographicQubo,
  type LexicographicQuboCriterion,
} from './lexicographic-qubo-calibration.js';

export interface AssignmentLexicographicCalibrationOptions {
  readonly additiveTolerance: number;
  readonly maxStates: number;
  readonly maxWork: number;
  readonly maxWeightedSolves: number;
}
/** Bind the integer critical-weight reference to the actual assignment
 * QUBO compiler. User-supplied penalty factors are not mutated. */
export function calibrateAssignmentPriorities(
  problem: AssignmentProblem,
  options: AssignmentLexicographicCalibrationOptions,
) {
  const zero: AssignmentProblem = { ...problem, penaltyOneHot: 0, penaltyCapacity: 0 };
  const reference = prepareAssignmentQuboMilp(zero);
  const m = problem.taskIds.length,
    n = problem.agentIds.length,
    N = m * n;
  if (N > 16)
    throw new RangeError('Assignment lexicographic bound exceeds sixteen binary variables');
  const oneHot: Array<LexicographicQuboCriterion['couplings'][number]> = [];
  const capacity: Array<LexicographicQuboCriterion['couplings'][number]> = [];
  for (let t = 0; t < m; t++)
    for (let a = 0; a < n; a++)
      for (let b = a + 1; b < n; b++) oneHot.push({ i: t * n + a, j: t * n + b, coefficient: 2 });
  for (let a = 0; a < n; a++)
    for (let t = 0; t < m; t++)
      for (let u = t + 1; u < m; u++) capacity.push({ i: t * n + a, j: u * n + a, coefficient: 1 });
  const criteria: LexicographicQuboCriterion[] = [
    {
      id: 'onehot-and-eligibility',
      constant: m,
      linear: problem.ineligible.flat().map((x) => (x ? 1 : -1)),
      couplings: oneHot,
    },
    {
      id: 'unit-agent-capacity',
      constant: 0,
      linear: new Array<number>(N).fill(0),
      couplings: capacity,
    },
    {
      id: 'negative-welfare',
      constant: 0,
      linear: problem.weights.flat().map((x) => -x),
      couplings: [...problem.couplings].map(([key, value]) => {
        const { q1, q2 } = decodeCouplingKey(key, N);
        return { i: q1, j: q2, coefficient: -value };
      }),
    },
  ];
  const exact = calibrateLexicographicQubo({ variables: N, criteria, ...options });
  const bits = Array.from({ length: N }, (_, i) => (exact.state >> i) & 1);
  const common = {
    assignmentDigest: reference.assignmentDigest,
    exact,
    bits,
    scope: 'integer-assignment-compiler-replay-not-analog-calibration' as const,
  };
  if (exact.lexicographicMinimum[0] !== '0' || exact.lexicographicMinimum[1] !== '0')
    return {
      ...common,
      status: 'hard-infeasible' as const,
      calibrated: null,
      assignment: null,
      compilerConstantShift: null,
    };
  const assignment = Array.from({ length: m }, (_, t) => bits.slice(t * n, (t + 1) * n).indexOf(1));
  if (!isValidAssignment(problem, assignment))
    throw new Error('Lexicographic assignment failed independent feasibility validation');
  // Avoid claiming numeric equivalence when intermediate additions can
  // exceed the exact conventional MILP coefficient domain.
  const a = BigInt(exact.weights[0]!),
    b = BigInt(exact.weights[1]!);
  const coefficientCap = 1_000_000_000_000n;
  const magnitude = (x: bigint) => (x < 0n ? -x : x);
  if (
    a * BigInt(Math.max(m, 2)) + b + 1_000_000_000n > coefficientCap ||
    exact.weightedQubo.linear.some((v) => magnitude(BigInt(v)) > coefficientCap) ||
    exact.weightedQubo.couplings.some((v) => magnitude(BigInt(v.coefficient)) > coefficientCap)
  )
    return {
      ...common,
      status: 'numeric-range-unavailable' as const,
      calibrated: null,
      assignment,
      compilerConstantShift: null,
    };
  const calibrated: AssignmentProblem = {
    ...structuredClone(problem),
    penaltyOneHot: Number(a),
    penaltyCapacity: Number(b),
  };
  const compiled = toAssignmentQubo(calibrated);
  const expected = new Map(
    exact.weightedQubo.couplings.map((e) => [e.i + ':' + e.j, BigInt(e.coefficient)]),
  );
  for (const [key, v] of compiled.quadratic) {
    const { q1, q2 } = decodeCouplingKey(key, N),
      k = q1 + ':' + q2;
    if (!Number.isSafeInteger(v) || BigInt(v) !== (expected.get(k) ?? 0n))
      throw new Error('Calibrated assignment QUBO coefficient mismatch');
    expected.delete(k);
  }
  if (
    [...expected.values()].some((x) => x !== 0n) ||
    compiled.linear.some(
      (v, i) => !Number.isSafeInteger(v) || BigInt(v) !== BigInt(exact.weightedQubo.linear[i]!),
    ) ||
    !Number.isSafeInteger(compiled.offset)
  )
    throw new Error('Calibrated assignment QUBO coefficient mismatch');
  const compilerConstantShift = BigInt(compiled.offset) - BigInt(exact.weightedQubo.constant);
  const replay = evaluateAssignmentQuboBits(calibrated, bits);
  if (!replay.hardConstraintFeasible)
    throw new Error('Calibrated assignment binary witness failed');
  return {
    ...common,
    status: 'exact-compiled' as const,
    calibrated,
    assignment,
    compilerConstantShift: compilerConstantShift.toString(),
  };
}
