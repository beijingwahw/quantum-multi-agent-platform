/** Validate independent external MILP evidence before entering scheduling comparisons. */
import {
  evaluateEventScheduleGap,
  type EventDrivenOperation,
  type EventDrivenSchedule,
  type EventScheduleGapEvidence,
} from './event-driven-scheduling.js';
import {
  solveExactEventSchedule,
  type ExactEventSchedulingReport,
} from './exact-event-scheduling.js';
import type { SchedulingBaselineResult } from './scheduling-baseline-report.js';
export interface EventMilpArtifact {
  readonly backend: 'milp';
  readonly solver: string;
  readonly scipyVersion: string;
  readonly objectiveSense: 'minimize';
  readonly problemDigest: string;
  readonly objective: number | null;
  readonly objectiveBound: number;
  readonly feasible: boolean;
  readonly provenOptimal: boolean;
  readonly solverReportedOptimal: boolean;
  readonly solverStatus: number;
  readonly solverDualBound: number | null;
  readonly solverMipGap: number | null;
  readonly solverTimeMs: number;
  readonly wallClockMs: number;
  readonly timeLimitSeconds: number;
  readonly schedule: EventDrivenSchedule | null;
}
export interface VerifiedEventMilpEvidence {
  readonly baseline: SchedulingBaselineResult;
  readonly scheduleEvidence: EventScheduleGapEvidence;
  readonly exactCrosscheck: ExactEventSchedulingReport | null;
  readonly proofMethod: 'static-bound' | 'exact-search' | 'unverified';
  readonly externalSolverReportedOptimal: boolean;
}
/** Independently bind and verify the returned timeline. Numerical MILP
 * solver status is preserved as metadata but does not itself authorize
 * an exact proof: use the static integer bound or the optional exact small
 * cross-check. Externally supplied wall time is still a declaration. */
export function verifyEventMilpBaseline(
  operations: readonly EventDrivenOperation[],
  artifact: EventMilpArtifact,
  maxExactNodes = 0,
): VerifiedEventMilpEvidence {
  const backend: unknown = artifact.backend,
    sense: unknown = artifact.objectiveSense;
  if (
    backend !== 'milp' ||
    sense !== 'minimize' ||
    typeof artifact.solver !== 'string' ||
    !artifact.solver.trim() ||
    typeof artifact.scipyVersion !== 'string' ||
    !artifact.scipyVersion.trim() ||
    typeof artifact.feasible !== 'boolean' ||
    typeof artifact.provenOptimal !== 'boolean' ||
    typeof artifact.solverReportedOptimal !== 'boolean' ||
    !Number.isSafeInteger(artifact.solverStatus) ||
    artifact.solverStatus < 0 ||
    artifact.solverStatus > 4 ||
    !Number.isFinite(artifact.solverTimeMs) ||
    artifact.solverTimeMs < 0 ||
    !Number.isFinite(artifact.wallClockMs) ||
    artifact.wallClockMs < artifact.solverTimeMs ||
    !Number.isFinite(artifact.timeLimitSeconds) ||
    artifact.timeLimitSeconds <= 0 ||
    !Number.isSafeInteger(maxExactNodes) ||
    maxExactNodes < 0 ||
    maxExactNodes > 100000 ||
    (artifact.solverDualBound !== null && !Number.isFinite(artifact.solverDualBound)) ||
    (artifact.solverMipGap !== null &&
      (!Number.isFinite(artifact.solverMipGap) || artifact.solverMipGap < 0)) ||
    (artifact.solverReportedOptimal &&
      (artifact.solverStatus !== 0 ||
        (artifact.solverMipGap !== null && artifact.solverMipGap > 1e-8)))
  )
    throw new RangeError('Invalid external MILP evidence metadata');
  if (!artifact.feasible || artifact.schedule === null || artifact.objective === null)
    throw new RangeError('External MILP has no feasible incumbent to compare');
  const scheduleEvidence = evaluateEventScheduleGap(operations, artifact.schedule),
    objective = scheduleEvidence.makespanCycles;
  if (
    artifact.problemDigest !== scheduleEvidence.problemDigest ||
    artifact.objective !== objective ||
    (artifact.solverDualBound !== null && artifact.solverDualBound > objective + 1e-6)
  )
    throw new RangeError('MILP model identity or objective mismatch');
  if (
    !Number.isSafeInteger(artifact.objectiveBound) ||
    artifact.objectiveBound < 0 ||
    artifact.objectiveBound > objective ||
    (artifact.provenOptimal && artifact.objectiveBound !== objective)
  )
    throw new RangeError('Invalid declared MILP bound');
  let bound = Number(scheduleEvidence.lowerBoundCycles),
    proofMethod: VerifiedEventMilpEvidence['proofMethod'] =
      scheduleEvidence.status === 'proven-optimal' ? 'static-bound' : 'unverified';
  const exactCrosscheck =
    maxExactNodes === 0 ? null : solveExactEventSchedule({ operations, maxNodes: maxExactNodes });
  if (exactCrosscheck) {
    if (exactCrosscheck.problemDigest !== scheduleEvidence.problemDigest)
      throw new Error('Independent exact model identity mismatch');
    if (
      (artifact.solverReportedOptimal || artifact.provenOptimal) &&
      exactCrosscheck.schedule.makespanCycles < objective
    )
      throw new RangeError('External solver optimum contradicts a verified better incumbent');
    if (
      (exactCrosscheck.status === 'proven-optimal' &&
        objective < exactCrosscheck.schedule.makespanCycles) ||
      artifact.objectiveBound > exactCrosscheck.schedule.makespanCycles
    )
      throw new RangeError('External MILP contradicts independent exact optimum');
    bound = Math.max(bound, Number(exactCrosscheck.lowerBoundCycles));
    if (bound > objective)
      throw new RangeError('External MILP contradicts the independent lower bound');
    if (proofMethod === 'unverified' && bound === objective) proofMethod = 'exact-search';
  }
  const baseline: SchedulingBaselineResult = {
    backend: 'milp',
    objective,
    objectiveSense: 'minimize',
    problemDigest: scheduleEvidence.problemDigest,
    objectiveBound: bound,
    feasible: true,
    provenOptimal: proofMethod !== 'unverified',
    wallClockMs: artifact.wallClockMs,
    metadata: {
      solver: artifact.solver,
      scipyVersion: artifact.scipyVersion,
      solverReportedOptimal: artifact.solverReportedOptimal,
      proofMethod,
      solverTimeMs: artifact.solverTimeMs,
      timeLimitSeconds: artifact.timeLimitSeconds,
    },
  };
  return {
    baseline,
    scheduleEvidence,
    exactCrosscheck,
    proofMethod,
    externalSolverReportedOptimal: artifact.solverReportedOptimal,
  };
}
