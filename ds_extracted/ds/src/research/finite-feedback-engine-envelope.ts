import { createHash } from 'node:crypto';
import {
  optimizeFiniteFeedbackEngineScheduling,
  type FiniteFeedbackEngineSchedulingRequest,
} from './finite-feedback-engine-scheduling.js';
import { verifyFiniteFeedbackEngineScheduling } from './finite-feedback-engine-scheduling-replay.js';
type Interval = { readonly lower: number; readonly upper: number };
export interface FiniteFeedbackEngineEnvelopeRequest {
  readonly engines: ReadonlyArray<{ readonly id: string; readonly availableTick: Interval }>;
  readonly jobs: ReadonlyArray<{
    readonly id: string;
    readonly recordReadyTick: Interval;
    readonly worstCaseServiceTicks: Interval;
    readonly deadlineTick: Interval;
    readonly eligibleEngineIds: readonly string[];
  }>;
  readonly maximumAdmittedJobs?: number;
  readonly maximumStates: number;
  readonly maximumTransitions: number;
  readonly maximumIndependentWork: number;
}
/** The declared box includes both endpoint scenarios. For a fixed ordered
 * engine assignment, later readiness/availability and longer service,
 * together with earlier deadlines, can never improve feasibility. Thus
 * pessimistic endpoint optimum is exact robust admission, optimistic
 * endpoint optimum exact possible admission within this box. */
export function certifyFiniteFeedbackEngineEnvelope(input: FiniteFeedbackEngineEnvelopeRequest) {
  const r = structuredClone(input),
    scope = 'finite-declared-feedback-engine-release-service-deadline-box-envelope' as const,
    safe = (x: number, min: number) => Number.isSafeInteger(x) && x >= min,
    interval = (v: Interval, min: number) =>
      safe(v.lower, min) && safe(v.upper, min) && v.lower <= v.upper;
  if (
    r.engines.some((e) => !interval(e.availableTick, 0)) ||
    r.jobs.some(
      (j) =>
        !interval(j.recordReadyTick, 0) ||
        !interval(j.worstCaseServiceTicks, 1) ||
        !interval(j.deadlineTick, 0),
    ) ||
    !safe(r.maximumIndependentWork, 1) ||
    r.maximumIndependentWork > 10000000
  )
    throw new RangeError('Invalid declared feedback timing box');
  const endpoint = (pessimistic: boolean): FiniteFeedbackEngineSchedulingRequest => ({
    engines: r.engines.map((e) => ({
      id: e.id,
      availableTick: pessimistic ? e.availableTick.upper : e.availableTick.lower,
    })),
    jobs: r.jobs.map((j) => ({
      id: j.id,
      recordReadyTick: pessimistic ? j.recordReadyTick.upper : j.recordReadyTick.lower,
      worstCaseServiceTicks: pessimistic
        ? j.worstCaseServiceTicks.upper
        : j.worstCaseServiceTicks.lower,
      deadlineTick: pessimistic ? j.deadlineTick.lower : j.deadlineTick.upper,
      eligibleEngineIds: j.eligibleEngineIds,
    })),
    maximumStates: r.maximumStates,
    maximumTransitions: r.maximumTransitions,
    ...(r.maximumAdmittedJobs === undefined ? {} : { maximumAdmittedJobs: r.maximumAdmittedJobs }),
  });
  const optimisticRequest = endpoint(false),
    pessimisticRequest = endpoint(true),
    optimistic = optimizeFiniteFeedbackEngineScheduling(optimisticRequest),
    pessimistic = optimizeFiniteFeedbackEngineScheduling(pessimisticRequest),
    optimisticReplay = verifyFiniteFeedbackEngineScheduling(
      optimisticRequest,
      optimistic,
      r.maximumIndependentWork,
    ),
    pessimisticReplay = verifyFiniteFeedbackEngineScheduling(
      pessimisticRequest,
      pessimistic,
      r.maximumIndependentWork,
    );
  if (!optimisticReplay.certificate || !pessimisticReplay.certificate)
    return {
      status: 'feedback-engine-box-endpoint-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const lo = pessimisticReplay.certificate,
    hi = optimisticReplay.certificate;
  if (lo.admittedCount > hi.admittedCount)
    throw new Error('Original feedback engine endpoint monotonicity contradicted');
  const certificate = {
    optimisticRequest,
    pessimisticRequest,
    optimistic,
    pessimistic,
    optimisticReplay,
    pessimisticReplay,
    robustAdmittedCount: lo.admittedCount,
    possibleAdmittedCount: hi.admittedCount,
    robustFixedSchedule: lo.selected,
    robustAdmissionVector: lo.admissionVector,
    possibleEndpointSchedule: hi.selected,
    possibleEndpointAdmissionVector: hi.admissionVector,
    robustOptimumInDeclaredTimingBoxEstablished: true as const,
    possibleOptimumInDeclaredTimingBoxEstablished: true as const,
    actualPhysicalDecoderLatencyEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'certified-declared-feedback-engine-timing-box-envelope' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
