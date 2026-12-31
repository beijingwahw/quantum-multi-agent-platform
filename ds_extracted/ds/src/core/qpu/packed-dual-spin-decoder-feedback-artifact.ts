import { createHash } from 'node:crypto';
import {
  compilePackedDualSpinDecoderEnvelopeArtifact,
  type PackedDualSpinDecoderEnvelopeArtifactRequest,
} from './packed-dual-spin-decoder-envelope-artifact.js';
import { verifyPackedDualSpinDecoderEnvelopeArtifact } from './packed-dual-spin-decoder-envelope-artifact-replay.js';
import {
  compileAbstractCssDecoderLookupControllerArtifact,
  type AbstractCssDecoderLookupControllerArtifactRequest,
} from '../../research/abstract-css-decoder-lookup-controller-artifact.js';
import { verifyAbstractCssDecoderLookupControllerArtifact } from '../../research/abstract-css-decoder-lookup-controller-artifact-replay.js';
export interface PackedDualSpinDecoderFeedbackArtifactRequest {
  readonly risk: PackedDualSpinDecoderEnvelopeArtifactRequest;
  readonly lookup: Omit<
    AbstractCssDecoderLookupControllerArtifactRequest,
    | 'decoder'
    | 'maximumIndependentDecoderWork'
    | 'completeRecordAvailableTick'
    | 'latestLookupCompleteTick'
  >;
  readonly declaredTerminalDetectorReadyDelayTicks: number;
  readonly latestDeclaredFeedbackCompleteTick: number;
}
/** Same original timed spin conveyor, declared repeated CSS MAP risk
 * envelope and portable lookup controller deadline. Terminal ideal
 * detector delay is an explicit model input, never a physical measurement. */
export function compilePackedDualSpinDecoderFeedbackArtifact(
  input: PackedDualSpinDecoderFeedbackArtifactRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-original-timed-dual-spin-declared-MAP-risk-portable-feedback-deadline-artifact' as const,
    safe = (x: number, min: number) => Number.isSafeInteger(x) && x >= min;
  if (
    !safe(r.declaredTerminalDetectorReadyDelayTicks, 0) ||
    !safe(r.latestDeclaredFeedbackCompleteTick, 0)
  )
    throw new RangeError('Invalid original declared terminal/feedback delay');
  const risk = compilePackedDualSpinDecoderEnvelopeArtifact(r.risk),
    riskReplay = verifyPackedDualSpinDecoderEnvelopeArtifact(r.risk, risk);
  if (!risk.certificate || !riskReplay.certificate)
    return {
      status: 'dual-spin-decoder-feedback-original-timing-risk-withheld' as const,
      scope,
      certificate: null,
    };
  const total = riskReplay.certificate.repeatedResources.totalRepeatedCycleTicks,
    available = total + r.declaredTerminalDetectorReadyDelayTicks;
  if (!safe(available, 0))
    throw new RangeError(
      'Original declared terminal record ready tick exceeds exact safe integer input bound',
    );
  const lookupRequest: AbstractCssDecoderLookupControllerArtifactRequest = {
    ...r.lookup,
    decoder: risk.certificate.decoderRequest,
    maximumIndependentDecoderWork: r.risk.maximumIndependentDecoderWork,
    completeRecordAvailableTick: available,
    latestLookupCompleteTick: r.latestDeclaredFeedbackCompleteTick,
  };
  const lookup = compileAbstractCssDecoderLookupControllerArtifact(lookupRequest),
    lookupReplay = verifyAbstractCssDecoderLookupControllerArtifact(lookupRequest, lookup);
  if (
    !lookup.certificate ||
    !lookupReplay.certificate ||
    lookup.certificate.decoderReplay.certificate.artifactDigest !==
      risk.certificate.decoderReplay.certificate.artifactDigest
  )
    return {
      status: 'dual-spin-decoder-feedback-same-original-decoder-lookup-withheld' as const,
      scope,
      certificate: null,
    };
  const admission = {
      riskCapCertified:
        riskReplay.certificate.risk.classification === 'declared-model-risk-cap-certified',
      declaredFeedbackDeadlineMet: lookupReplay.certificate.timing.declaredDeadlineMet,
      admittedOnDeclaredModels:
        riskReplay.certificate.risk.classification === 'declared-model-risk-cap-certified' &&
        lookupReplay.certificate.timing.declaredDeadlineMet,
      recordAvailableTick: String(available),
      totalRepeatedCycleTicks: String(total),
      lookupTiming: lookupReplay.certificate.timing,
      risk: riskReplay.certificate.risk,
    },
    certificate = {
      risk,
      riskReplay,
      lookupRequest,
      lookup,
      lookupReplay,
      admission,
      physicalTerminalDetectorTimingEstablished: false as const,
      actualPhysicalLogicalFailureRateEstablished: false as const,
      actualPhysicalDecoderLatencyEstablished: false as const,
      hardwareExecuted: false as const,
    };
  return {
    status: 'compiled-declared-dual-spin-decoder-feedback-artifact' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
