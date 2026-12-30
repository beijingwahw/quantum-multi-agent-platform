import type { AssignmentProblem } from '../quantum-optimizer.js';
import { QuantumEngineError } from '../../utils/errors.js';
import {
  calibrateAssignmentDyadicPenaltyFrontier,
  type AssignmentDyadicPenaltyRequest,
} from '../../research/assignment-dyadic-penalty.js';
import { QpuElapsedDeadline, monotonicQpuClock } from './qpu-elapsed-deadline.js';
import { exactBinary64Units } from '../../utils/exact-binary64.js';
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
  readonly isingVerificationCount: number;
  readonly radiusVerificationCount: number;
  readonly expandedCandidateCount: number;
  readonly uniformIsingRadiusEvidence?: {
    readonly requestedRadiusNumerator: string;
    readonly strictRadiusCeiling: {
      readonly numerator: string;
      readonly denominator: number;
      readonly exponent2: -1074;
      readonly strict: true;
    } | null;
    readonly scope: 'declared-host-coefficient-radius-not-device';
  };
  readonly hostPreparationElapsedMs: number;
  readonly originalAssignmentBudgetMs?: number;
  readonly remainingBridgeBudgetMs?: number;
  readonly scope: 'exact-host-penalty-calibration-not-analog-precision';
}
/** Host proof preparation consumes the same declared assignment solve
 * wall budget as the subsequent backend bridge. Bounded proof loops
 * cooperate at deterministic checkpoints, and elapsed/invalid monotonic
 * clocks never grant dispatch. The backend receives only the rounded-down remaining budget.
 */
export function prepareCertifiedQpuPenaltyAdmission(
  problem: AssignmentProblem,
  policy: Omit<AssignmentDyadicPenaltyRequest, 'requireRoundedIsingProof'>,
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
  // Input snapshotting is part of host preparation, not a free pre-budget task.
  problem = structuredClone(problem);
  policy = structuredClone(policy);
  deadline?.remaining();
  const calibration = calibrateAssignmentDyadicPenaltyFrontier(
    problem,
    { ...policy, requireRoundedIsingProof: true },
    deadline === null
      ? undefined
      : () => {
          deadline.remaining();
        },
  );
  if (calibration.status !== 'exact-primitive-and-compiled-separation')
    throw new QuantumEngineError(
      'Certified QPU penalty calibration withheld backend call: ' + calibration.status,
      calibration.status === 'ising-radius-not-certified'
        ? {
            cause: {
              kind: 'declared-host-radius-search-withheld',
              verifiedCandidates: calibration.verificationCount,
              radiusVerificationCount: calibration.radiusVerificationCount,
              strongestCompletedCandidate: calibration.strongestRadiusCandidate,
              unexaminedCandidateCount: calibration.unexaminedCandidateCount,
              scope: 'tested-candidates-only-not-global-nonexistence-or-device',
            },
          }
        : undefined,
    );
  const variant = calibration.calibrated,
    proof = calibration.isingProof;
  if (!proof?.allNearGroundHardFeasible || !proof.allFeasibleGroundStatesHardOptimal)
    throw new QuantumEngineError(
      'Certified QPU Ising separation withheld backend call: missing accepted frontier proof',
    );
  const radiusPolicy = policy.requiredUniformIsingRadius;
  const radiusProof = calibration.radiusProof;
  if (
    radiusPolicy !== undefined &&
    (radiusProof === null ||
      (radiusProof.status !== 'positive-strict-cover-radius' &&
        radiusProof.status !== 'vacuous-unbounded-cover-radius'))
  )
    throw new QuantumEngineError(
      'Certified QPU uniform Ising radius withheld backend call: missing accepted proof',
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
    isingVerificationCount: calibration.isingVerificationCount,
    radiusVerificationCount: calibration.radiusVerificationCount,
    expandedCandidateCount: calibration.expandedCandidateCount,
    ...(radiusPolicy === undefined || radiusProof === null
      ? {}
      : {
          uniformIsingRadiusEvidence: {
            requestedRadiusNumerator: exactBinary64Units(radiusPolicy.radius).toString(),
            strictRadiusCeiling: radiusProof.strictRadiusCeiling,
            scope: 'declared-host-coefficient-radius-not-device' as const,
          },
        }),
    hostPreparationElapsedMs,
    ...(assignmentSolveTimeoutMs === undefined || remainingBridgeBudgetMs === undefined
      ? {}
      : { originalAssignmentBudgetMs: assignmentSolveTimeoutMs, remainingBridgeBudgetMs }),
    scope: 'exact-host-penalty-calibration-not-analog-precision',
  };
  return {
    problem: variant,
    evidence,
    remainingBridgeBudgetMs,
    // Internal bridge admission shares the very same original deadline.
    sharedDeadline: deadline ?? undefined,
  };
}
