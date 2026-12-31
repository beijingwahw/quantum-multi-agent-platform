import { createHash } from 'node:crypto';
import { compilePackedDualSpinRepeatedFaultArtifact } from './packed-dual-spin-repeated-fault-artifact.js';
import { verifyPackedDualSpinRepeatedFaultArtifact } from './packed-dual-spin-repeated-fault-artifact-replay.js';
import {
  compileAbstractCssKnownStateFeedbackArtifact,
  type AbstractCssKnownStateFeedbackArtifactRequest,
} from '../../research/abstract-css-known-state-feedback-artifact.js';
import { verifyAbstractCssKnownStateFeedbackArtifact } from '../../research/abstract-css-known-state-feedback-artifact-replay.js';
import type { PackedDualSpinKnownStateDecoderArtifactRequest } from './packed-dual-spin-known-state-decoder-artifact.js';
export interface PackedDualSpinKnownStateFeedbackArtifactRequest extends PackedDualSpinKnownStateDecoderArtifactRequest {
  readonly lookup: Omit<
    AbstractCssKnownStateFeedbackArtifactRequest['lookup'],
    'completeRecordAvailableTick' | 'latestLookupCompleteTick'
  >;
  readonly declaredTerminalDetectorReadyDelayTicks: number;
  readonly latestDeclaredFeedbackCompleteTick: number;
}
/** Bind original timed dual-spin syndrome/idle circuit, known-target
 * representative recovery and declared complete-record deadline. */
export function compilePackedDualSpinKnownStateFeedbackArtifact(
  input: PackedDualSpinKnownStateFeedbackArtifactRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-original-timed-dual-spin-known-pure-stabilizer-state-portable-feedback-artifact-not-unknown-logical-admission' as const,
    safe = (x: number) => Number.isSafeInteger(x) && x >= 0;
  if (
    !safe(r.declaredTerminalDetectorReadyDelayTicks) ||
    !safe(r.latestDeclaredFeedbackCompleteTick) ||
    'census' in r.noise ||
    'maximumIndependentCensusWork' in r.noise
  )
    throw new RangeError('Original timed known-state feedback inputs invalid');
  const repeated = compilePackedDualSpinRepeatedFaultArtifact(r.repeated),
    repeatedReplay = verifyPackedDualSpinRepeatedFaultArtifact(r.repeated, repeated);
  if (!repeated.certificate || !repeatedReplay.certificate)
    return {
      status: 'dual-spin-known-state-feedback-original-timing-withheld' as const,
      scope,
      certificate: null,
    };
  const total = repeatedReplay.certificate.repeatedResources.totalRepeatedCycleTicks,
    available = total + r.declaredTerminalDetectorReadyDelayTicks;
  if (!safe(available))
    throw new RangeError('Original known-state record availability exceeds integer bound');
  const request: AbstractCssKnownStateFeedbackArtifactRequest = {
      knownState: {
        decoder: {
          ...r.noise,
          census: repeated.certificate.faultModel,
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
    },
    knownFeedback = compileAbstractCssKnownStateFeedbackArtifact(request),
    knownFeedbackReplay = verifyAbstractCssKnownStateFeedbackArtifact(request, knownFeedback);
  if (!knownFeedbackReplay.certificate)
    return {
      status: 'dual-spin-known-state-feedback-original-model-withheld' as const,
      scope,
      certificate: null,
    };
  const certificate = {
    repeated,
    repeatedReplay,
    request,
    knownFeedback,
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
  };
  return {
    status: 'compiled-declared-dual-spin-known-state-feedback-artifact' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
