import { createHash } from 'node:crypto';
import {
  evaluateOpticalModeProjection,
  type OpticalModeProjectionRequest,
} from './optical-mode-projection.js';
import {
  evaluateCollectedPhotonBellFromLocalAmplitudes,
  type SharedPhotonComplexAmplitude,
} from './shared-photon-bell-amplitudes.js';
import {
  evaluateOpticalBellLinkBudget,
  type OpticalNodeCycle,
  type OpticalLinkProbability,
} from './optical-bell-link-budget.js';
export interface OpticalModeLinkPipelineRequest {
  readonly contextId: string;
  readonly nodeA: {
    readonly mode: OpticalModeProjectionRequest;
    readonly emptyReturnB0: SharedPhotonComplexAmplitude;
    readonly baseCycle: OpticalNodeCycle;
  };
  readonly nodeB: {
    readonly mode: OpticalModeProjectionRequest;
    readonly emptyReturnB0: SharedPhotonComplexAmplitude;
    readonly baseCycle: OpticalNodeCycle;
  };
  /** baseCycle excludes the explicit compensation duration, which is added exactly once. */
  readonly residualCoherence: SharedPhotonComplexAmplitude;
  readonly sourceProbability: OpticalLinkProbability;
  readonly inputTransmission: OpticalLinkProbability;
  readonly outputTransmission: OpticalLinkProbability;
  readonly conversionEfficiency: OpticalLinkProbability;
  readonly detectorEfficiency: OpticalLinkProbability;
  readonly falseHeraldProbability: OpticalLinkProbability;
  readonly falseHeraldBellFidelityInterval: readonly [
    OpticalLinkProbability,
    OpticalLinkProbability,
  ];
  readonly minimumSourceIntervalPicoseconds: number;
  readonly maxIntegerBits: number;
}
/** Exact chain of a declared finite projection, shared-photon detector state,
 * then source/channel/receiver/periodic resource budget. Local projected gate
 * amplitudes already include write–read and return; no extra success factor is
 * multiplied. Compensation duration contributes once to each local cycle. */
export function evaluateOpticalModeLinkPipeline(r: OpticalModeLinkPipelineRequest) {
  if (
    typeof r.contextId !== 'string' ||
    r.contextId.trim().length === 0 ||
    r.contextId.length > 256
  )
    throw new RangeError('Invalid optical pipeline context');
  const a = evaluateOpticalModeProjection(r.nodeA.mode),
    b = evaluateOpticalModeProjection(r.nodeB.mode);
  const bell = evaluateCollectedPhotonBellFromLocalAmplitudes({
    contextId: r.contextId,
    nodeA: {
      emptyReturnB0: r.nodeA.emptyReturnB0,
      collectedT0: a.branch0.collectedAmplitude,
      collectedT1: a.branch1.collectedAmplitude,
    },
    nodeB: {
      emptyReturnB0: r.nodeB.emptyReturnB0,
      collectedT0: b.branch0.collectedAmplitude,
      collectedT1: b.branch1.collectedAmplitude,
    },
    residualCoherence: r.residualCoherence,
    maxIntegerBits: r.maxIntegerBits,
  });
  const cycle = (base: OpticalNodeCycle, additional: number): OpticalNodeCycle => {
    const values = [base.opticalSequencePicoseconds, base.communicationHoldPicoseconds, additional];
    if (
      values.some((x) => !Number.isSafeInteger(x) || x < 0) ||
      base.opticalSequencePicoseconds < 1 ||
      base.communicationHoldPicoseconds < base.opticalSequencePicoseconds
    )
      throw new RangeError('Invalid base optical pipeline cycle');
    const opticalSequencePicoseconds = base.opticalSequencePicoseconds + additional,
      communicationHoldPicoseconds = base.communicationHoldPicoseconds + additional;
    if (
      !Number.isSafeInteger(opticalSequencePicoseconds) ||
      !Number.isSafeInteger(communicationHoldPicoseconds)
    )
      throw new RangeError('Optical pipeline cycle overflow');
    return { ...base, opticalSequencePicoseconds, communicationHoldPicoseconds };
  };
  const link = evaluateOpticalBellLinkBudget({
    contextId: r.contextId,
    protocol: 'single-shared-photon',
    nodeA: cycle(r.nodeA.baseCycle, a.additionalDurationPicoseconds),
    nodeB: cycle(r.nodeB.baseCycle, b.additionalDurationPicoseconds),
    minimumSourceIntervalPicoseconds: r.minimumSourceIntervalPicoseconds,
    sourceProbability: r.sourceProbability,
    inputTransmission: r.inputTransmission,
    outputTransmission: r.outputTransmission,
    conversionEfficiency: r.conversionEfficiency,
    detectorEfficiency: r.detectorEfficiency,
    acceptedPerSharedPhoton: bell.acceptedPerSharedPhoton,
    acceptedBellFidelity: bell.weightedConditionalBellFidelity ?? { numerator: 0, denominator: 1 },
    falseHeraldProbability: r.falseHeraldProbability,
    falseHeraldBellFidelityInterval: r.falseHeraldBellFidelityInterval,
    maxRationalBits: r.maxIntegerBits,
  });
  return {
    pipelineDigest: createHash('sha256')
      .update(
        JSON.stringify({
          id: r.contextId,
          modeA: a.modelDigest,
          modeB: b.modelDigest,
          bell: bell.contextDigest,
          link: link.modelDigest,
        }),
      )
      .digest('hex'),
    modeA: a,
    modeB: b,
    bell,
    link,
    trueAcceptedBellFidelityDefined: bell.weightedConditionalBellFidelity !== null,
    evidenceOrigin: 'declared-model' as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
