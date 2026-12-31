import { createHash } from 'node:crypto';
import { verifyFiniteFeedbackEngineScheduling } from './finite-feedback-engine-scheduling-replay.js';
import type {
  FiniteFeedbackEngineEnvelopeRequest,
  certifyFiniteFeedbackEngineEnvelope,
} from './finite-feedback-engine-envelope.js';
export type FiniteFeedbackEngineEnvelopeReport = ReturnType<
  typeof certifyFiniteFeedbackEngineEnvelope
>;
export function verifyFiniteFeedbackEngineEnvelope(
  input: FiniteFeedbackEngineEnvelopeRequest,
  claimed: FiniteFeedbackEngineEnvelopeReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const safe = (x: number, min: number) => Number.isSafeInteger(x) && x >= min,
      interval = (x: { lower: number; upper: number }, min: number) =>
        safe(x.lower, min) && safe(x.upper, min) && x.lower <= x.upper;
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
      return mismatch('Original feedback timing box invalid');
    const endpoint = (lo: 'lower' | 'upper', deadline: 'lower' | 'upper') => ({
        engines: r.engines.map((e) => ({ id: e.id, availableTick: e.availableTick[lo] })),
        jobs: r.jobs.map((j) => ({
          id: j.id,
          recordReadyTick: j.recordReadyTick[lo],
          worstCaseServiceTicks: j.worstCaseServiceTicks[lo],
          deadlineTick: j.deadlineTick[deadline],
          eligibleEngineIds: j.eligibleEngineIds,
        })),
        maximumStates: r.maximumStates,
        maximumTransitions: r.maximumTransitions,
        ...(r.maximumAdmittedJobs === undefined
          ? {}
          : { maximumAdmittedJobs: r.maximumAdmittedJobs }),
      }),
      optimisticRequest = endpoint('lower', 'upper'),
      pessimisticRequest = endpoint('upper', 'lower');
    if (
      JSON.stringify(optimisticRequest) !== JSON.stringify(c.optimisticRequest) ||
      JSON.stringify(pessimisticRequest) !== JSON.stringify(c.pessimisticRequest)
    )
      return mismatch('Original endpoint inputs differ');
    const optimisticReplay = verifyFiniteFeedbackEngineScheduling(
        optimisticRequest,
        c.optimistic,
        r.maximumIndependentWork,
      ),
      pessimisticReplay = verifyFiniteFeedbackEngineScheduling(
        pessimisticRequest,
        c.pessimistic,
        r.maximumIndependentWork,
      );
    if (
      !optimisticReplay.certificate ||
      !pessimisticReplay.certificate ||
      JSON.stringify(optimisticReplay) !== JSON.stringify(c.optimisticReplay) ||
      JSON.stringify(pessimisticReplay) !== JSON.stringify(c.pessimisticReplay)
    )
      return mismatch('Original endpoint independent schedule proofs differ');
    const lo = pessimisticReplay.certificate,
      hi = optimisticReplay.certificate;
    if (lo.admittedCount > hi.admittedCount)
      return mismatch('Original endpoint count monotonicity contradicted');
    const expected = {
        optimisticRequest,
        pessimisticRequest,
        optimistic: c.optimistic,
        pessimistic: c.pessimistic,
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
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'certified-declared-feedback-engine-timing-box-envelope') ||
      !Object.is(
        p.scope,
        'finite-declared-feedback-engine-release-service-deadline-box-envelope',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original feedback endpoint envelope or model scope differs');
    return {
      status: 'verified-declared-feedback-engine-timing-box-envelope' as const,
      certificate: {
        artifactDigest: digest,
        robustAdmittedCount: lo.admittedCount,
        possibleAdmittedCount: hi.admittedCount,
        robustFixedSchedule: lo.selected,
        robustAdmissionVector: lo.admissionVector,
        actualPhysicalDecoderLatencyEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
