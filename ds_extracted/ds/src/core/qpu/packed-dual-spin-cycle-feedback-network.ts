import { createHash } from 'node:crypto';
import {
  compilePackedDualSpinDecoderFeedbackArtifact,
  type PackedDualSpinDecoderFeedbackArtifactRequest,
} from './packed-dual-spin-decoder-feedback-artifact.js';
import { verifyPackedDualSpinDecoderFeedbackArtifact } from './packed-dual-spin-decoder-feedback-artifact-replay.js';
import {
  simulateFiniteFtqcCycleFeedbackNetwork,
  type FiniteFtqcCycleFeedbackNetworkRequest,
} from '../../research/finite-ftqc-cycle-feedback-network.js';
import { verifyFiniteFtqcCycleFeedbackNetwork } from '../../research/finite-ftqc-cycle-feedback-network-replay.js';
export interface PackedDualSpinCycleFeedbackNetworkRequest {
  readonly jobs: ReadonlyArray<{
    readonly id: string;
    readonly originTick: number;
    readonly feedback: PackedDualSpinDecoderFeedbackArtifactRequest;
    readonly declaredSyndromeFrameOverheadBytes: number;
    readonly declaredDecoderStartupTicks: number;
    readonly declaredReturnFrameBytes: number;
    readonly declaredWaitAfterRecordReadyTicks: number;
  }>;
  readonly architecture: Omit<FiniteFtqcCycleFeedbackNetworkRequest, 'packets'>;
}
/** Cross-layer finite timing/risk/portable policy to shared classical
 * network lanes. Original decoder bit width and portable policy worst
 * service are derived, never caller substitutes; framing and link rates
 * remain explicit model inputs. All deadlines and risk caps must pass. */
export function compilePackedDualSpinCycleFeedbackNetwork(
  input: PackedDualSpinCycleFeedbackNetworkRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-original-timed-dual-spin-portable-decoder-cycle-network-feedback-artifact' as const,
    safe = (x: number, min: number) => Number.isSafeInteger(x) && x >= min;
  if (
    !safe(r.jobs.length, 1) ||
    r.jobs.length > 32 ||
    new Set(r.jobs.map((x) => x.id)).size !== r.jobs.length ||
    r.jobs.some(
      (x) =>
        typeof x.id !== 'string' ||
        !x.id.trim() ||
        !safe(x.originTick, 0) ||
        !safe(x.declaredSyndromeFrameOverheadBytes, 0) ||
        !safe(x.declaredDecoderStartupTicks, 1) ||
        !safe(x.declaredReturnFrameBytes, 1) ||
        !safe(x.declaredWaitAfterRecordReadyTicks, 0),
    ) ||
    'packets' in r.architecture
  )
    throw new RangeError('Invalid original dual-spin cycle network job or architecture population');
  const proofs = [],
    packets: Array<FiniteFtqcCycleFeedbackNetworkRequest['packets'][number]> = [];
  for (const j of r.jobs) {
    const artifact = compilePackedDualSpinDecoderFeedbackArtifact(j.feedback),
      replay = verifyPackedDualSpinDecoderFeedbackArtifact(j.feedback, artifact);
    if (!artifact.certificate || !replay.certificate)
      return {
        status: 'dual-spin-cycle-network-original-feedback-proof-withheld' as const,
        scope,
        certificate: null,
      };
    const a = replay.certificate.admission,
      bitCount = artifact.certificate.lookup.certificate.bytecodeRequest.policy.inputBitCount;
    const measurementReadyTick = j.originTick + Number(a.recordAvailableTick),
      decoderServiceTicks =
        j.declaredDecoderStartupTicks + Number(a.lookupTiming.worstCaseLookupTicks),
      syndromeBytes = Math.ceil(bitCount / 8) + j.declaredSyndromeFrameOverheadBytes,
      waitStartTick = measurementReadyTick + j.declaredWaitAfterRecordReadyTicks,
      latestValidTick = j.originTick + j.feedback.latestDeclaredFeedbackCompleteTick;
    if (
      !safe(measurementReadyTick, 0) ||
      !safe(decoderServiceTicks, 1) ||
      !safe(syndromeBytes, 1) ||
      !safe(waitStartTick, 0) ||
      !safe(latestValidTick, 0)
    )
      throw new RangeError('Original timing-bound packet exceeds integer range');
    if (waitStartTick > latestValidTick)
      return {
        status: 'dual-spin-cycle-network-original-wait-after-deadline-withheld' as const,
        scope,
        certificate: null,
      };
    packets.push({
      id: j.id,
      measurementReadyTick,
      syndromeBytes,
      decoderServiceTicks,
      feedback: { bytes: j.declaredReturnFrameBytes, waitStartTick, latestValidTick },
    });
    proofs.push({
      id: j.id,
      artifact,
      replay,
      originalDetectorBitCount: bitCount,
      originalPortableServiceTicks: a.lookupTiming.worstCaseLookupTicks,
      riskCapCertified: a.riskCapCertified,
      standaloneDeclaredDeadlineMet: a.declaredFeedbackDeadlineMet,
    });
  }
  packets.sort((x, y) => x.measurementReadyTick - y.measurementReadyTick);
  const networkRequest: FiniteFtqcCycleFeedbackNetworkRequest = { ...r.architecture, packets },
    network = simulateFiniteFtqcCycleFeedbackNetwork(networkRequest),
    networkReplay = verifyFiniteFtqcCycleFeedbackNetwork(networkRequest, network);
  if (!networkReplay.certificate)
    return {
      status: 'dual-spin-cycle-network-declared-architecture-withheld' as const,
      scope,
      certificate: null,
    };
  const n = networkReplay.certificate,
    allDeclaredRiskCapsCertified = proofs.every((x) => x.riskCapCertified),
    allStandaloneDeclaredDeadlinesMet = proofs.every((x) => x.standaloneDeclaredDeadlineMet),
    admission = {
      allDeclaredRiskCapsCertified,
      allStandaloneDeclaredDeadlinesMet,
      allNetworkDeclaredDeadlinesMet: n.allDeclaredFeedbackDeadlinesMet,
      admittedOnDeclaredModels:
        allDeclaredRiskCapsCertified &&
        allStandaloneDeclaredDeadlinesMet &&
        n.allDeclaredFeedbackDeadlinesMet,
      missedFeedbackIds: n.missedFeedbackIds,
      maximumSequencerWaitTicks: n.maximumSequencerWaitTicks,
      maximumDecoderQueueTicks: n.maximumDecoderQueueTicks,
      maximumIngressQueueTicks: n.maximumIngressQueueTicks,
      maximumEgressQueueTicks: n.maximumEgressQueueTicks,
    };
  const certificate = {
    proofs,
    networkRequest,
    network,
    networkReplay,
    admission,
    actualPhysicalDecoderLatencyEstablished: false as const,
    actualPhysicalLogicalFailureRateEstablished: false as const,
    physicalNetworkTimingEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'compiled-declared-dual-spin-cycle-feedback-network' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
