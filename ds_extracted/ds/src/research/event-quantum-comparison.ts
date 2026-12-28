/** Connect event scheduling's verified model to the publication-safe baseline contract. */
import { performance } from 'node:perf_hooks';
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
import {
  compareSchedulingResults,
  type QuantumSchedulingResult,
  type SchedulingComparison,
} from './scheduling-baseline-report.js';
export interface EventQuantumComparisonRequest {
  readonly operations: readonly EventDrivenOperation[];
  readonly maxClassicalNodes: number;
  readonly candidateSchedule: EventDrivenSchedule;
  readonly candidateWallClockMs: number;
  readonly candidateResources: QuantumSchedulingResult['resourceCost'];
  readonly evidenceOrigin: 'measured' | 'simulated' | 'synthetic';
}
export interface EventQuantumComparisonReport {
  readonly problemDigest: string;
  readonly evidenceOrigin: EventQuantumComparisonRequest['evidenceOrigin'];
  readonly exactBaseline: ExactEventSchedulingReport;
  readonly candidateMakespanEvidence: EventScheduleGapEvidence;
  readonly comparison: SchedulingComparison;
}
/** Both incumbent and candidate are independently checked in the same
 * declared fixed resource/precedence model. Timing/resource provenance remains
 * caller-supplied; a cold local exact solve is not a controlled equal-budget
 * quantum-speedup experiment. */
export function compareEventQuantumSchedule(
  request: EventQuantumComparisonRequest,
): EventQuantumComparisonReport {
  const origin: unknown = request.evidenceOrigin;
  if (origin !== 'measured' && origin !== 'simulated' && origin !== 'synthetic')
    throw new RangeError('Invalid evidence origin');
  const candidateMakespanEvidence = evaluateEventScheduleGap(
    request.operations,
    request.candidateSchedule,
  );
  const problemDigest = candidateMakespanEvidence.problemDigest;
  const start = performance.now();
  const exactBaseline = solveExactEventSchedule({
    operations: request.operations,
    maxNodes: request.maxClassicalNodes,
  });
  const wallClockMs = performance.now() - start;
  if (exactBaseline.problemDigest !== problemDigest)
    throw new Error('Event scheduling model identity mismatch');
  const comparison = compareSchedulingResults(
    {
      backend: 'exact-custom',
      objective: exactBaseline.schedule.makespanCycles,
      objectiveSense: 'minimize',
      objectiveBound: Number(exactBaseline.lowerBoundCycles),
      provenOptimal: exactBaseline.status === 'proven-optimal',
      feasible: true,
      wallClockMs,
      problemDigest,
      metadata: {
        nodeLimit: request.maxClassicalNodes,
        exploredNodes: exactBaseline.exploredNodes,
        evidence: 'verified-schedule-and-bounded-search',
      },
    },
    {
      objective: request.candidateSchedule.makespanCycles,
      objectiveSense: 'minimize',
      feasible: true,
      wallClockMs: request.candidateWallClockMs,
      resourceCost: request.candidateResources,
      problemDigest,
    },
  );
  return {
    problemDigest,
    evidenceOrigin: origin,
    exactBaseline,
    candidateMakespanEvidence,
    comparison,
  };
}
