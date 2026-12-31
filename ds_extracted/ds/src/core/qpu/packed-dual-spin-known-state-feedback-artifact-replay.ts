import { createHash } from 'node:crypto';
import { verifyPackedDualSpinRepeatedFaultArtifact } from './packed-dual-spin-repeated-fault-artifact-replay.js';
import {
  verifyAbstractCssKnownStateFeedbackArtifact,
  resolveVerifiedCssKnownStateFeedbackRecord,
} from '../../research/abstract-css-known-state-feedback-artifact-replay.js';
import type {
  PackedDualSpinKnownStateFeedbackArtifactRequest,
  compilePackedDualSpinKnownStateFeedbackArtifact,
} from './packed-dual-spin-known-state-feedback-artifact.js';
export type PackedDualSpinKnownStateFeedbackArtifactReport = ReturnType<
  typeof compilePackedDualSpinKnownStateFeedbackArtifact
>;
export function verifyPackedDualSpinKnownStateFeedbackArtifact(
  input: PackedDualSpinKnownStateFeedbackArtifactRequest,
  claimed: PackedDualSpinKnownStateFeedbackArtifactReport,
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
    const safe = (x: number) => Number.isSafeInteger(x) && x >= 0;
    if (
      !safe(r.declaredTerminalDetectorReadyDelayTicks) ||
      !safe(r.latestDeclaredFeedbackCompleteTick) ||
      'census' in r.noise ||
      'maximumIndependentCensusWork' in r.noise
    )
      return mismatch('Original timed known-state feedback inputs invalid');
    const repeatedReplay = verifyPackedDualSpinRepeatedFaultArtifact(r.repeated, c.repeated);
    if (
      !repeatedReplay.certificate ||
      Object.is(c.repeated.certificate, null) ||
      Object.is(c.repeated.certificate, undefined) ||
      JSON.stringify(repeatedReplay) !== JSON.stringify(c.repeatedReplay)
    )
      return mismatch('Original repeated timing and fault manifest differs');
    const total = repeatedReplay.certificate.repeatedResources.totalRepeatedCycleTicks,
      available = total + r.declaredTerminalDetectorReadyDelayTicks;
    if (!safe(available))
      return mismatch('Original known-state record availability exceeds integer bound');
    const request = {
      knownState: {
        decoder: {
          ...r.noise,
          census: c.repeated.certificate.faultModel,
          maximumIndependentCensusWork: r.repeated.maximumIndependentFaultWork,
        },
        maximumIndependentDecoderWork: r.maximumIndependentDecoderWork,
        knownLogicalStateGenerators: r.knownLogicalStateGenerators,
        maximumStateWork: r.maximumStateWork,
      },
      maximumDeclaredKnownStateFailure: r.maximumDeclaredKnownStateFailure,
      lookup: {
        ...r.lookup,
        completeRecordAvailableTick: available,
        latestLookupCompleteTick: r.latestDeclaredFeedbackCompleteTick,
      },
    };
    if (JSON.stringify(request) !== JSON.stringify(c.request))
      return mismatch('Original actual timed known-state recovery input differs');
    const knownFeedbackReplay = verifyAbstractCssKnownStateFeedbackArtifact(
      request,
      c.knownFeedback,
    );
    if (
      !knownFeedbackReplay.certificate ||
      JSON.stringify(knownFeedbackReplay) !== JSON.stringify(c.knownFeedbackReplay)
    )
      return mismatch('Original independently verified known-state feedback proof differs');
    const expected = {
        repeated: c.repeated,
        repeatedReplay,
        request,
        knownFeedback: c.knownFeedback,
        knownFeedbackReplay,
        totalRepeatedCycleTicks: String(total),
        recordAvailableTick: String(available),
        admission: knownFeedbackReplay.certificate.admission,
        knownPureStabilizerStateOnly: true as const,
        generalUnknownLogicalStateAdmissionEstablished: false as const,
        actualHardwareNoiseCalibrationEstablished: false as const,
        actualPhysicalDecoderLatencyEstablished: false as const,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-declared-dual-spin-known-state-feedback-artifact') ||
      !Object.is(
        p.scope,
        'finite-original-timed-dual-spin-known-pure-stabilizer-state-portable-feedback-artifact-not-unknown-logical-admission',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original timed known-state feedback scope or admission differs');
    return {
      status: 'verified-declared-dual-spin-known-state-feedback-artifact' as const,
      certificate: {
        artifactDigest: digest,
        admission: expected.admission,
        recordAvailableTick: expected.recordAvailableTick,
        knownPureStabilizerStateOnly: true as const,
        generalUnknownLogicalStateAdmissionEstablished: false as const,
        actualHardwareNoiseCalibrationEstablished: false as const,
        actualPhysicalDecoderLatencyEstablished: false as const,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
export function resolveVerifiedPackedDualSpinKnownStateFeedbackRecord(
  input: PackedDualSpinKnownStateFeedbackArtifactRequest,
  claimed: PackedDualSpinKnownStateFeedbackArtifactReport,
  record: string,
) {
  const v = verifyPackedDualSpinKnownStateFeedbackArtifact(input, claimed);
  if (!v.certificate?.admission.admittedForDeclaredKnownStateOnly || !claimed.certificate)
    return {
      status: 'declared-dual-spin-known-state-feedback-withheld' as const,
      action: null,
      bitTests: null,
    };
  return resolveVerifiedCssKnownStateFeedbackRecord(
    claimed.certificate.request,
    claimed.certificate.knownFeedback,
    record,
  );
}
