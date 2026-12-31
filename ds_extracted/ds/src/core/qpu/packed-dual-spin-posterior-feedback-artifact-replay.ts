import { createHash } from 'node:crypto';
import { verifyPackedDualSpinRepeatedFaultArtifact } from './packed-dual-spin-repeated-fault-artifact-replay.js';
import {
  verifyAbstractCssPosteriorBoxFeedbackArtifact,
  resolveVerifiedCssPosteriorBoxFeedbackRecord,
} from '../../research/abstract-css-posterior-box-feedback-artifact-replay.js';
import type {
  PackedDualSpinPosteriorFeedbackArtifactRequest,
  compilePackedDualSpinPosteriorFeedbackArtifact,
} from './packed-dual-spin-posterior-feedback-artifact.js';
export type PackedDualSpinPosteriorFeedbackArtifactReport = ReturnType<
  typeof compilePackedDualSpinPosteriorFeedbackArtifact
>;
export function verifyPackedDualSpinPosteriorFeedbackArtifact(
  input: PackedDualSpinPosteriorFeedbackArtifactRequest,
  claimed: PackedDualSpinPosteriorFeedbackArtifactReport,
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
      'census' in r.scenarioTable.common ||
      'maximumIndependentCensusWork' in r.scenarioTable.common
    )
      return mismatch('Original timed posterior feedback inputs invalid');
    const repeatedReplay = verifyPackedDualSpinRepeatedFaultArtifact(r.repeated, c.repeated);
    if (
      !repeatedReplay.certificate ||
      Object.is(c.repeated.certificate, null) ||
      Object.is(c.repeated.certificate, undefined) ||
      JSON.stringify(repeatedReplay) !== JSON.stringify(c.repeatedReplay)
    )
      return mismatch('Original repeated timing and source fault manifest differs');
    const total = repeatedReplay.certificate.repeatedResources.totalRepeatedCycleTicks,
      available = total + r.declaredTerminalDetectorReadyDelayTicks;
    if (!safe(available))
      return mismatch('Original declared posterior detector availability integer exceeds bound');
    const scenarioTable = {
        ...r.scenarioTable,
        common: {
          ...r.scenarioTable.common,
          census: c.repeated.certificate.faultModel,
          maximumIndependentCensusWork: r.repeated.maximumIndependentFaultWork,
        },
      },
      request = {
        posteriorPolicy: {
          posterior: {
            scenarioTable,
            declaredPrior: r.declaredPrior,
            detectorRecords: r.detectorRecords,
            maximumObservations: r.maximumObservations,
          },
          maximumPolicyWork: r.maximumPolicyWork,
        },
        maximumDeclaredRelaxedPosteriorFailure: r.maximumDeclaredRelaxedPosteriorFailure,
        lookup: {
          ...r.lookup,
          completeRecordAvailableTick: available,
          latestLookupCompleteTick: r.latestDeclaredFeedbackCompleteTick,
        },
      };
    if (JSON.stringify(request) !== JSON.stringify(c.request))
      return mismatch('Original timing-bound scenario posterior and lookup input differs');
    const posteriorFeedbackReplay = verifyAbstractCssPosteriorBoxFeedbackArtifact(
      request,
      c.posteriorFeedback,
    );
    if (
      !posteriorFeedbackReplay.certificate ||
      JSON.stringify(posteriorFeedbackReplay) !== JSON.stringify(c.posteriorFeedbackReplay)
    )
      return mismatch('Original independent declared posterior-box feedback proof differs');
    const expected = {
        repeated: c.repeated,
        repeatedReplay,
        request,
        posteriorFeedback: c.posteriorFeedback,
        posteriorFeedbackReplay,
        totalRepeatedCycleTicks: String(total),
        recordAvailableTick: String(available),
        admission: posteriorFeedbackReplay.certificate.admission,
        actualHardwareNoiseCalibrationEstablished: false as const,
        actualPhysicalDecoderLatencyEstablished: false as const,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-declared-dual-spin-posterior-feedback-artifact') ||
      !Object.is(
        p.scope,
        'finite-original-timed-dual-spin-declared-posterior-box-risk-portable-feedback-artifact',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch(
        'Original timed posterior feedback risk and declared readiness scope differs',
      );
    return {
      status: 'verified-declared-dual-spin-posterior-feedback-artifact' as const,
      certificate: {
        artifactDigest: digest,
        admission: expected.admission,
        recordAvailableTick: expected.recordAvailableTick,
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
export function resolveVerifiedPackedDualSpinPosteriorFeedbackRecord(
  input: PackedDualSpinPosteriorFeedbackArtifactRequest,
  claimed: PackedDualSpinPosteriorFeedbackArtifactReport,
  record: string,
) {
  const v = verifyPackedDualSpinPosteriorFeedbackArtifact(input, claimed);
  if (!v.certificate?.admission.admittedOnDeclaredModels || !claimed.certificate)
    return {
      status: 'declared-dual-spin-posterior-feedback-withheld' as const,
      action: null,
      bitTests: null,
    };
  return resolveVerifiedCssPosteriorBoxFeedbackRecord(
    claimed.certificate.request,
    claimed.certificate.posteriorFeedback,
    record,
  );
}
