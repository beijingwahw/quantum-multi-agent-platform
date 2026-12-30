/** The actual soft-penalty assignment QUBO, independently checked against MILP. */
import { createHash } from 'node:crypto';
import { exactBinary64Units as units } from '../utils/exact-binary64.js';
import {
  decodeCouplingKey,
  isValidAssignment,
  toAssignmentQubo,
  type AssignmentProblem,
} from '../core/quantum-optimizer.js';

const MAX_VARIABLES = 128;
const MAX_COEFFICIENT = 1e12;
const EXACT_WORK_LIMIT = 5_000_000;
const MODEL = 'assignment-soft-qubo-v1';
const view = new DataView(new ArrayBuffer(8));
export interface QuboPairCoefficient {
  readonly left: number;
  readonly right: number;
  readonly coefficient: number;
}
export interface AssignmentQuboMilpModel {
  readonly model: 'assignment-soft-qubo-v1';
  readonly assignmentDigest: string;
  readonly problemDigest: string;
  readonly nVariables: number;
  readonly offset: number;
  readonly linear: readonly number[];
  readonly quadratic: readonly QuboPairCoefficient[];
}
export interface AssignmentQuboMilpArtifact {
  readonly problemDigest: string;
  readonly backend: 'milp';
  readonly solver: string;
  readonly solverVersion: string;
  readonly objectiveSense: 'minimize';
  readonly bits: readonly number[] | null;
  readonly objective: number | null;
  readonly exactObjectiveNumerator: string | null;
  readonly solverReportedOptimal: boolean;
  readonly solverStatus: number;
  readonly solverDualBound: number | null;
  readonly wallClockMs: number;
  readonly solverTimeMs: number;
  readonly timeLimitSeconds: number;
}
export interface AssignmentQuboWitnessReport {
  readonly problemDigest: string;
  readonly bits: readonly number[];
  readonly softObjective: number;
  readonly exactObjectiveNumerator: string;
  readonly exponent2: -1074;
  readonly hardConstraintFeasible: boolean;
  readonly assignment: readonly number[] | null;
  readonly solverReportedOptimal: boolean;
  readonly independentlyProvenOptimal: boolean;
  readonly exactSoftOptimumNumerator: string | null;
  readonly exactSoftGapNumerator: string | null;
  readonly exactBestHardFeasibleEnergyNumerator: string | null;
  readonly exactPenaltySeparationNumerator: string | null;
  readonly exactBestHardInfeasibleEnergyNumerator: string | null;
  /** Positive iff every soft optimum is hard-feasible; zero indicates a tie. */
  readonly exactInfeasibleMinusFeasibleGapNumerator: string | null;
  readonly exactSoftOptimumFeasibleCount: number | null;
  readonly exactSoftOptimumInfeasibleCount: number | null;
  readonly exactSearchStatus: 'complete' | 'budget-exhausted';
  readonly wallClockMs: number;
  readonly solverTimeMs: number;
  readonly numericalSolverDualBound: number | null;
  readonly quantumAdvantageClaimAllowed: false;
}
function hash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
function hex(value: number): string {
  view.setFloat64(0, value === 0 ? 0 : value);
  return view.getBigUint64(0).toString(16).padStart(16, '0');
}
function coefficient(value: number): void {
  if (!Number.isFinite(value) || Math.abs(value) > MAX_COEFFICIENT)
    throw new RangeError('QUBO coefficient outside bounded numerical MILP range');
}
function identifiers(ids: readonly string[]): void {
  if (ids.some((id) => typeof id !== 'string' || !id.trim()) || new Set(ids).size !== ids.length)
    throw new RangeError('Assignment QUBO requires distinct nonempty identity labels');
}
/** Bind compiled coefficients and original hard-assignment interpretation.
 * The digest uses binary64 hex, not cross-language decimal formatting. */
export function prepareAssignmentQuboMilp(problem: AssignmentProblem): AssignmentQuboMilpModel {
  const nVariables = problem.taskIds.length * problem.agentIds.length;
  if (!Number.isSafeInteger(nVariables) || nVariables < 1 || nVariables > MAX_VARIABLES)
    throw new RangeError('Assignment QUBO outside bounded MILP variable range');
  identifiers(problem.taskIds);
  identifiers(problem.agentIds);
  for (const row of problem.ineligible)
    if (Array.from(row).some((v) => typeof v !== 'boolean'))
      throw new RangeError('Assignment masks must contain booleans');
  for (const [key] of problem.couplings)
    if (!Number.isSafeInteger(key))
      throw new RangeError('Assignment coupling key must be a safe integer');
  const qubo = toAssignmentQubo(problem);
  const quadratic = [...qubo.quadratic]
    .filter(([, v]) => v !== 0)
    .map(([key, value]) => {
      const { q1, q2 } = decodeCouplingKey(key, nVariables);
      return { left: q1, right: q2, coefficient: value };
    })
    .sort((a, b) => a.left - b.left || a.right - b.right);
  const linear = Array.from(qubo.linear);
  coefficient(qubo.offset);
  linear.forEach(coefficient);
  quadratic.forEach((q) => {
    coefficient(q.coefficient);
  });
  const assignmentDigest = hash([
    'assignment-hard-interpretation-v1',
    problem.taskIds,
    problem.agentIds,
    problem.weights.map((row) => row.map(hex)),
    problem.ineligible,
    [...problem.couplings].sort((a, b) => a[0] - b[0]).map(([key, value]) => [key, hex(value)]),
    hex(problem.penaltyOneHot),
    hex(problem.penaltyCapacity),
  ]);
  const problemDigest = hash([
    MODEL,
    assignmentDigest,
    nVariables,
    hex(qubo.offset),
    linear.map(hex),
    quadratic.map((q) => [q.left, q.right, hex(q.coefficient)]),
  ]);
  return {
    model: MODEL,
    assignmentDigest,
    problemDigest,
    nVariables,
    offset: qubo.offset,
    linear,
    quadratic,
  };
}
function isBinaryVector(value: unknown, n: number): value is readonly number[] {
  if (!Array.isArray(value) || value.length !== n) return false;
  for (let i = 0; i < n; i++) if (value[i] !== 0 && value[i] !== 1) return false;
  return true;
}
function decodeBits(problem: AssignmentProblem, bits: readonly number[]): number[] | null {
  const m = problem.taskIds.length,
    n = problem.agentIds.length;
  const assignment = new Array<number>(m).fill(-1);
  for (let t = 0; t < m; t++) {
    for (let a = 0; a < n; a++)
      if (bits[t * n + a] === 1) {
        if (assignment[t] !== -1) return null;
        assignment[t] = a;
      }
  }
  return isValidAssignment(problem, assignment) ? assignment : null;
}
export interface AssignmentQuboBitWitness {
  readonly problemDigest: string;
  readonly exactObjectiveNumerator: string;
  readonly exponent2: -1074;
  readonly hardConstraintFeasible: boolean;
  readonly assignment: readonly number[] | null;
}

/** Evaluate a declared complete bitstring (never reconstruct a raw invalid
 * quantum state from a partial assignment). */
export function evaluateAssignmentQuboBits(
  problem: AssignmentProblem,
  bits: readonly number[],
): AssignmentQuboBitWitness {
  const model = prepareAssignmentQuboMilp(problem);
  if (!isBinaryVector(bits, model.nVariables)) throw new RangeError('Invalid binary QUBO witness');
  let numerator = units(model.offset);
  for (let i = 0; i < bits.length; i++) if (bits[i] === 1) numerator += units(model.linear[i]!);
  for (const q of model.quadratic)
    if (bits[q.left] === 1 && bits[q.right] === 1) numerator += units(q.coefficient);
  const assignment = decodeBits(problem, bits);
  return {
    problemDigest: model.problemDigest,
    exactObjectiveNumerator: numerator.toString(),
    exponent2: -1074,
    hardConstraintFeasible: assignment !== null,
    assignment,
  };
}

/** Verify the returned MILP incumbent independently. A numerical optimal
 * status is not an exact proof; small bounded instances are exhaustively
 * enumerated in the identical dyadic soft objective, including infeasible
 * bitstrings. The best hard-feasible energy is a separate quantity. */
export function verifyAssignmentQuboMilp(
  problem: AssignmentProblem,
  artifact: AssignmentQuboMilpArtifact,
  maxExactStates = 65536,
): AssignmentQuboWitnessReport {
  const model = prepareAssignmentQuboMilp(problem),
    n = model.nVariables;
  const declaredBackend: unknown = artifact.backend;
  const declaredSense: unknown = artifact.objectiveSense;
  if (
    artifact.problemDigest !== model.problemDigest ||
    declaredBackend !== 'milp' ||
    declaredSense !== 'minimize'
  )
    throw new RangeError('Assignment QUBO MILP identity mismatch');
  if (
    typeof artifact.solver !== 'string' ||
    !artifact.solver.trim() ||
    typeof artifact.solverVersion !== 'string' ||
    !artifact.solverVersion.trim() ||
    typeof artifact.solverReportedOptimal !== 'boolean' ||
    !Number.isSafeInteger(artifact.solverStatus) ||
    artifact.solverStatus < 0 ||
    (artifact.solverReportedOptimal && artifact.solverStatus !== 0) ||
    !Number.isFinite(artifact.wallClockMs) ||
    artifact.wallClockMs < 0 ||
    !Number.isFinite(artifact.solverTimeMs) ||
    artifact.solverTimeMs < 0 ||
    artifact.solverTimeMs > artifact.wallClockMs ||
    !Number.isFinite(artifact.timeLimitSeconds) ||
    artifact.timeLimitSeconds <= 0 ||
    artifact.timeLimitSeconds > 60 ||
    (artifact.solverDualBound !== null && !Number.isFinite(artifact.solverDualBound)) ||
    !Number.isSafeInteger(maxExactStates) ||
    maxExactStates < 0 ||
    maxExactStates > 1_000_000
  )
    throw new RangeError('Invalid bounded QUBO MILP metadata');
  const bits = artifact.bits;
  if (
    !isBinaryVector(bits, n) ||
    artifact.objective === null ||
    !Number.isFinite(artifact.objective) ||
    typeof artifact.exactObjectiveNumerator !== 'string' ||
    !/^-?(0|[1-9][0-9]*)$/.test(artifact.exactObjectiveNumerator) ||
    artifact.exactObjectiveNumerator.length > 400
  )
    throw new RangeError('Invalid or missing binary QUBO incumbent');
  const lin = model.linear.map(units),
    quad = model.quadratic.map((q) => ({ ...q, scaled: units(q.coefficient) })),
    offset = units(model.offset);
  function energy(b: readonly number[]): bigint {
    let e = offset;
    for (let i = 0; i < n; i++) if (b[i] === 1) e += lin[i]!;
    for (const q of quad) if (b[q.left] === 1 && b[q.right] === 1) e += q.scaled;
    return e;
  }
  const exact = energy(bits);
  if (exact.toString() !== artifact.exactObjectiveNumerator)
    throw new RangeError('QUBO incumbent exact objective mismatch');
  let numerical = model.offset,
    l1 = Math.abs(model.offset);
  for (let i = 0; i < n; i++)
    if (bits[i] === 1) {
      numerical += model.linear[i]!;
      l1 += Math.abs(model.linear[i]!);
    }
  for (const q of model.quadratic)
    if (bits[q.left] === 1 && bits[q.right] === 1) {
      numerical += q.coefficient;
      l1 += Math.abs(q.coefficient);
    }
  const roundingTolerance = 128 * Number.EPSILON * Math.max(1, l1) * (n + quad.length + 1);
  if (Math.abs(numerical - artifact.objective) > roundingTolerance)
    throw new RangeError('QUBO incumbent numerical objective mismatch');
  if (
    artifact.solverDualBound !== null &&
    artifact.solverDualBound > artifact.objective + Math.max(roundingTolerance, 1e-7)
  )
    throw new RangeError('Numerical MILP dual bound contradicts its incumbent');
  const assignment = decodeBits(problem, bits);
  let best: bigint | null = null,
    bestHard: bigint | null = null,
    bestInvalid: bigint | null = null,
    bestHardCount = 0,
    bestInvalidCount = 0;
  const states = n <= 22 ? 2 ** n : Infinity;
  const complete = states <= maxExactStates && states * (n + quad.length + 1) <= EXACT_WORK_LIMIT;
  if (complete) {
    const candidate = new Array<number>(n).fill(0);
    for (let state = 0; state < states; state++) {
      for (let i = 0; i < n; i++) candidate[i] = (state >>> i) & 1;
      const value = energy(candidate);
      if (best === null || value < best) best = value;
      if (decodeBits(problem, candidate) !== null) {
        if (bestHard === null || value < bestHard) {
          bestHard = value;
          bestHardCount = 1;
        } else if (value === bestHard) bestHardCount++;
      } else {
        if (bestInvalid === null || value < bestInvalid) {
          bestInvalid = value;
          bestInvalidCount = 1;
        } else if (value === bestInvalid) bestInvalidCount++;
      }
    }
  }
  const gap = best === null ? null : exact - best;
  if (gap !== null && gap < 0n)
    throw new RangeError('QUBO incumbent contradicts independent exact optimum');
  if (artifact.solverReportedOptimal && gap !== null && gap !== 0n)
    throw new RangeError('QUBO solver-reported optimum contradicted by exact enumeration');
  return {
    problemDigest: model.problemDigest,
    bits: [...bits],
    softObjective: numerical,
    exactObjectiveNumerator: exact.toString(),
    exponent2: -1074,
    hardConstraintFeasible: assignment !== null,
    assignment,
    solverReportedOptimal: artifact.solverReportedOptimal,
    independentlyProvenOptimal: gap === 0n,
    exactSoftOptimumNumerator: best?.toString() ?? null,
    exactSoftGapNumerator: gap?.toString() ?? null,
    exactBestHardFeasibleEnergyNumerator: bestHard?.toString() ?? null,
    exactPenaltySeparationNumerator:
      best !== null && bestHard !== null ? (bestHard - best).toString() : null,
    exactBestHardInfeasibleEnergyNumerator: bestInvalid?.toString() ?? null,
    exactInfeasibleMinusFeasibleGapNumerator:
      bestInvalid !== null && bestHard !== null ? (bestInvalid - bestHard).toString() : null,
    exactSoftOptimumFeasibleCount: complete ? (bestHard === best ? bestHardCount : 0) : null,
    exactSoftOptimumInfeasibleCount: complete
      ? bestInvalid === best
        ? bestInvalidCount
        : 0
      : null,
    exactSearchStatus: complete ? 'complete' : 'budget-exhausted',
    wallClockMs: artifact.wallClockMs,
    solverTimeMs: artifact.solverTimeMs,
    numericalSolverDualBound: artifact.solverDualBound,
    quantumAdvantageClaimAllowed: false,
  };
}

// Internal exact binary64 arithmetic shared by independent bounded certificates.
export { units as exactBinary64Units };
