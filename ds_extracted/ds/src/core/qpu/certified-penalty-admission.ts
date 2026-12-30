import type { AssignmentProblem } from '../quantum-optimizer.js';
import { QuantumEngineError } from '../../utils/errors.js';
import {
  calibrateAssignmentDyadicPenaltyFrontier,
  type AssignmentDyadicPenaltyRequest,
} from '../../research/assignment-dyadic-penalty.js';
import { certifyAssignmentIsingSeparation } from '../../research/assignment-ising-separation.js';
import { QpuElapsedDeadline, monotonicQpuClock } from './qpu-elapsed-deadline.js';
export interface CertifiedPenaltyAdmissionEvidence {
  readonly originalOneHot: number;
  readonly originalCapacity: number;
  readonly selectedOneHot: number;
  readonly selectedCapacity: number;
  readonly compiledProblemDigest: string;
  readonly isingModelDigest: string;
  readonly isingMarginNumerator: string | null;
  readonly isingAllFeasibleMinimizersHardOptimal: boolean;
  readonly isingRelativeEnergyErrorMaxNumerator: string;
  readonly primitiveMarginNumerator: string | null;
  readonly compiledMarginNumerator: string | null;
  readonly toleranceNumerator: string;
  readonly exponent2: -1074;
  readonly statesVisited: number;
  readonly compiledVerificationCount: number;
  readonly hostPreparationElapsedMs: number;
  readonly originalAssignmentBudgetMs?: number;
  readonly remainingBridgeBudgetMs?: number;
  readonly scope: 'exact-host-penalty-calibration-not-analog-precision';
}
/** Host proof preparation consumes the same declared assignment solve
 * wall budget as the subsequent backend bridge. CPU computation may be
 * noncooperative, but an elapsed/invalid monotonic clock never grants
 * dispatch. The backend receives only the rounded-down remaining budget.
 */
export function prepareCertifiedQpuPenaltyAdmission(
  problem: AssignmentProblem,
  policy: AssignmentDyadicPenaltyRequest,
  assignmentSolveTimeoutMs?: number,
  clock: () => number = monotonicQpuClock,
) {
  const timing: { started: number | null; last: number | null } = { started: null, last: null };
  const trackedClock = () => {
    const now = clock();
    if (!Number.isFinite(now) || (timing.last !== null && now < timing.last))
      throw new QuantumEngineError('Certified QPU penalty preparation invalid monotonic clock');
    timing.started ??= now;
    timing.last = now;
    return now;
  };
  const deadline =
    assignmentSolveTimeoutMs === undefined
      ? null
      : new QpuElapsedDeadline(
          assignmentSolveTimeoutMs,
          trackedClock,
          'Certified QPU penalty preparation',
        );
  if (deadline === null) trackedClock();
  const calibration = calibrateAssignmentDyadicPenaltyFrontier(problem, policy);
  if (calibration.status !== 'exact-primitive-and-compiled-separation')
    throw new QuantumEngineError(
      'Certified QPU penalty calibration withheld backend call: ' + calibration.status,
    );
  const variant = calibration.calibrated,
    proof = certifyAssignmentIsingSeparation(variant, policy);
  if (proof.status !== 'complete')
    throw new QuantumEngineError(
      'Certified QPU Ising separation withheld backend call: ' + proof.status,
    );
  if (!proof.allNearGroundHardFeasible)
    throw new QuantumEngineError(
      'Certified QPU Ising separation withheld backend call: rounded Ising invalid-state margin insufficient',
    );
  if (!proof.allFeasibleGroundStatesHardOptimal)
    throw new QuantumEngineError(
      'Certified QPU Ising separation withheld backend call: rounded Ising ground-state hard-welfare ambiguity',
    );
  const remainingBridgeBudgetMs = deadline === null ? undefined : deadline.remaining();
  if (deadline === null) trackedClock();
  // trackedClock has returned at least at preparation start and end.
  const { started, last } = timing;
  if (started === null || last === null)
    throw new Error('Missing certified QPU preparation timing');
  const hostPreparationElapsedMs = last - started;
  const evidence: CertifiedPenaltyAdmissionEvidence = {
    originalOneHot: problem.penaltyOneHot,
    originalCapacity: problem.penaltyCapacity,
    selectedOneHot: variant.penaltyOneHot,
    selectedCapacity: variant.penaltyCapacity,
    compiledProblemDigest: calibration.calibratedProblemDigest,
    isingModelDigest: proof.isingModelDigest,
    isingMarginNumerator: proof.marginNumerator,
    isingAllFeasibleMinimizersHardOptimal: proof.allFeasibleGroundStatesHardOptimal,
    isingRelativeEnergyErrorMaxNumerator: proof.relativeEnergyErrorMaxNumerator,
    primitiveMarginNumerator: calibration.primitiveMarginNumerator,
    compiledMarginNumerator: calibration.compiledMarginNumerator,
    toleranceNumerator: calibration.toleranceNumerator,
    exponent2: -1074,
    statesVisited: calibration.statesVisited,
    compiledVerificationCount: calibration.verificationCount,
    hostPreparationElapsedMs,
    ...(assignmentSolveTimeoutMs === undefined || remainingBridgeBudgetMs === undefined
      ? {}
      : { originalAssignmentBudgetMs: assignmentSolveTimeoutMs, remainingBridgeBudgetMs }),
    scope: 'exact-host-penalty-calibration-not-analog-precision',
  };
  return { problem: variant, evidence, remainingBridgeBudgetMs };
}
