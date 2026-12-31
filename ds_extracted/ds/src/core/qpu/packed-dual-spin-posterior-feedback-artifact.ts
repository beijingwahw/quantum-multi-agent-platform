import { createHash } from 'node:crypto';
import {
  compilePackedDualSpinRepeatedFaultArtifact,
  type PackedDualSpinRepeatedFaultArtifactRequest,
} from './packed-dual-spin-repeated-fault-artifact.js';
import { verifyPackedDualSpinRepeatedFaultArtifact } from './packed-dual-spin-repeated-fault-artifact-replay.js';
import {
  compileAbstractCssPosteriorBoxFeedbackArtifact,
  type AbstractCssPosteriorBoxFeedbackArtifactRequest,
} from '../../research/abstract-css-posterior-box-feedback-artifact.js';
import { verifyAbstractCssPosteriorBoxFeedbackArtifact } from '../../research/abstract-css-posterior-box-feedback-artifact-replay.js';
import type { AbstractCssScenarioTableBundleRequest } from '../../research/abstract-css-scenario-table-bundle.js';
import type { AbstractCssDeclaredScenarioPosteriorEnvelopeRequest } from '../../research/abstract-css-declared-scenario-posterior-envelope.js';
export interface PackedDualSpinPosteriorFeedbackArtifactRequest {
  readonly repeated: PackedDualSpinRepeatedFaultArtifactRequest;
  readonly scenarioTable: Omit<AbstractCssScenarioTableBundleRequest, 'common'> & {
    readonly common: Omit<
      AbstractCssScenarioTableBundleRequest['common'],
      'census' | 'maximumIndependentCensusWork'
    >;
  };
  readonly declaredPrior: AbstractCssDeclaredScenarioPosteriorEnvelopeRequest['declaredPrior'];
  readonly detectorRecords: readonly string[];
  readonly maximumObservations: number;
  readonly maximumPolicyWork: number;
  readonly maximumDeclaredRelaxedPosteriorFailure: AbstractCssPosteriorBoxFeedbackArtifactRequest['maximumDeclaredRelaxedPosteriorFailure'];
  readonly lookup: Omit<
    AbstractCssPosteriorBoxFeedbackArtifactRequest['lookup'],
    'completeRecordAvailableTick' | 'latestLookupCompleteTick'
  >;
  readonly declaredTerminalDetectorReadyDelayTicks: number;
  readonly latestDeclaredFeedbackCompleteTick: number;
}
/** Actual original timed repeated dual-spin circuit supplies the common
 * scenario fault model. Declared observations are caller/model inputs;
 * robust posterior risk and portable feedback deadline remain model-only. */
export function compilePackedDualSpinPosteriorFeedbackArtifact(
  input: PackedDualSpinPosteriorFeedbackArtifactRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-original-timed-dual-spin-declared-posterior-box-risk-portable-feedback-artifact' as const,
    safe = (x: number) => Number.isSafeInteger(x) && x >= 0;
  if (
    !safe(r.declaredTerminalDetectorReadyDelayTicks) ||
    !safe(r.latestDeclaredFeedbackCompleteTick) ||
    'census' in r.scenarioTable.common ||
    'maximumIndependentCensusWork' in r.scenarioTable.common
  )
    throw new RangeError('Original timed posterior feedback inputs invalid');
  const repeated = compilePackedDualSpinRepeatedFaultArtifact(r.repeated),
    repeatedReplay = verifyPackedDualSpinRepeatedFaultArtifact(r.repeated, repeated);
  if (!repeated.certificate || !repeatedReplay.certificate)
    return {
      status: 'dual-spin-posterior-feedback-original-timing-withheld' as const,
      scope,
      certificate: null,
    };
  const total = repeatedReplay.certificate.repeatedResources.totalRepeatedCycleTicks,
    available = total + r.declaredTerminalDetectorReadyDelayTicks;
  if (!safe(available))
    throw new RangeError(
      'Original declared posterior record availability exceeds exact integer input',
    );
  const scenarioTable: AbstractCssScenarioTableBundleRequest = {
    ...r.scenarioTable,
    common: {
      ...r.scenarioTable.common,
      census: repeated.certificate.faultModel,
      maximumIndependentCensusWork: r.repeated.maximumIndependentFaultWork,
    },
  };
  const request: AbstractCssPosteriorBoxFeedbackArtifactRequest = {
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
    },
    posteriorFeedback = compileAbstractCssPosteriorBoxFeedbackArtifact(request),
    posteriorFeedbackReplay = verifyAbstractCssPosteriorBoxFeedbackArtifact(
      request,
      posteriorFeedback,
    );
  if (!posteriorFeedbackReplay.certificate)
    return {
      status: 'dual-spin-posterior-feedback-original-declared-model-withheld' as const,
      scope,
      certificate: null,
    };
  const certificate = {
    repeated,
    repeatedReplay,
    request,
    posteriorFeedback,
    posteriorFeedbackReplay,
    totalRepeatedCycleTicks: String(total),
    recordAvailableTick: String(available),
    admission: posteriorFeedbackReplay.certificate.admission,
    actualHardwareNoiseCalibrationEstablished: false as const,
    actualPhysicalDecoderLatencyEstablished: false as const,
    actualPhysicalLogicalFailureRateEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'compiled-declared-dual-spin-posterior-feedback-artifact' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
