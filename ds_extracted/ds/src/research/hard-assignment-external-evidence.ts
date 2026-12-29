import { type AssignmentProblem, isValidAssignment } from '../core/quantum-optimizer.js';
import {
  exactQpuWelfareModel,
  roundedQpuWelfare,
  snapshotAssignmentProblem,
} from '../core/qpu/exact-assignment-welfare.js';
import {
  hardQuadraticAssignmentDigest,
  solveHardQuadraticAssignmentBound,
  type HardQuadraticAssignmentOptions,
} from './hard-quadratic-assignment-bound.js';
/** External MILP/CP-SAT declarations stay distinct from independent exact
 * hard assignment feasibility and objective bound evidence. */
export interface HardAssignmentExternalArtifact {
  readonly modelDigest: string;
  readonly backend: 'milp' | 'cp-sat';
  readonly solver: string;
  readonly solverVersion: string;
  readonly status: 'optimal' | 'feasible' | 'infeasible' | 'unknown';
  readonly assignment: readonly number[] | null;
  readonly exactObjectiveNumerator: string | null;
  readonly solverReportedObjective: number | null;
  readonly wallClockMs: number;
  readonly timeLimitMs: number;
}
export function certifyHardAssignmentExternalWitness(
  input: AssignmentProblem,
  artifact: HardAssignmentExternalArtifact,
  options: HardQuadraticAssignmentOptions,
) {
  const p = snapshotAssignmentProblem(input),
    digest = hardQuadraticAssignmentDigest(p);
  const backend: unknown = artifact.backend,
    status: unknown = artifact.status;
  if (
    artifact.modelDigest !== digest ||
    (backend !== 'milp' && backend !== 'cp-sat') ||
    typeof artifact.solver !== 'string' ||
    !artifact.solver.trim() ||
    typeof artifact.solverVersion !== 'string' ||
    !artifact.solverVersion.trim() ||
    (status !== 'optimal' &&
      status !== 'feasible' &&
      status !== 'infeasible' &&
      status !== 'unknown') ||
    !Number.isFinite(artifact.wallClockMs) ||
    artifact.wallClockMs < 0 ||
    !Number.isFinite(artifact.timeLimitMs) ||
    artifact.timeLimitMs <= 0
  )
    throw new RangeError('Invalid or mismatched external hard assignment evidence');
  const raw: unknown = artifact.assignment;
  let objective: bigint | null = null,
    assignment: number[] | null = null;
  if (artifact.status === 'optimal' || artifact.status === 'feasible') {
    if (!Array.isArray(raw) || !Array.from(raw).every(Number.isSafeInteger))
      throw new RangeError('External hard assignment witness missing');
    assignment = Array.from(raw) as number[];
    if (!isValidAssignment(p, assignment))
      throw new RangeError('External hard assignment violates capacity or eligibility');
    objective = exactQpuWelfareModel(p).score(assignment);
    if (
      artifact.exactObjectiveNumerator !== objective.toString() ||
      artifact.solverReportedObjective === null ||
      !Number.isFinite(artifact.solverReportedObjective)
    )
      throw new RangeError('External hard assignment objective witness mismatch');
    const rounded = roundedQpuWelfare(objective);
    if (
      Math.abs(artifact.solverReportedObjective - rounded) >
      1e-8 * Math.max(1, Math.abs(rounded))
    )
      throw new RangeError('External numerical objective contradicts replayed assignment');
  } else if (
    raw !== null ||
    artifact.exactObjectiveNumerator !== null ||
    artifact.solverReportedObjective !== null
  )
    throw new RangeError('Non-solution artifact cannot carry solution evidence');
  const reference = solveHardQuadraticAssignmentBound(p, options);
  const upper = reference.upperBound === null ? null : BigInt(reference.upperBound.numerator);
  if (
    objective !== null &&
    (reference.status === 'infeasible' || (upper !== null && objective > upper))
  )
    throw new Error('External witness contradicts independent hard reference');
  const incumbent = reference.objective === null ? null : BigInt(reference.objective.numerator);
  const proven = objective !== null && upper !== null && objective === upper;
  const contradicted =
    (artifact.status === 'optimal' &&
      objective !== null &&
      incumbent !== null &&
      incumbent > objective) ||
    (artifact.status === 'infeasible' && incumbent !== null);
  return {
    modelDigest: digest,
    solver: artifact.solver,
    solverVersion: artifact.solverVersion,
    backend: artifact.backend,
    solverStatus: artifact.status,
    assignment,
    witnessObjective:
      objective === null ? null : { numerator: objective.toString(), exponent2: -1074 as const },
    independentlyProvenOptimal: proven,
    independentlyProvenInfeasible: reference.status === 'infeasible',
    independentUpperBound: reference.upperBound,
    independentWitnessGap:
      objective !== null && upper !== null
        ? { numerator: (upper - objective).toString(), exponent2: -1074 as const }
        : null,
    declarationContradicted: contradicted,
    referenceStatus: reference.status,
    referenceNodes: reference.nodesVisited,
    referenceWork: reference.work,
    wallClockMs: artifact.wallClockMs,
    timeLimitMs: artifact.timeLimitMs,
    quantumAdvantageClaimAllowed: false as const,
  };
}
