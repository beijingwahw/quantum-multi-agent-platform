import { createHash } from 'node:crypto';
import { verifyPackedDualSpinDecoderFeedbackArtifact } from './packed-dual-spin-decoder-feedback-artifact-replay.js';
import { verifyFiniteFtqcCycleFeedbackNetwork } from '../../research/finite-ftqc-cycle-feedback-network-replay.js';
import type { FiniteFtqcCycleFeedbackNetworkRequest } from '../../research/finite-ftqc-cycle-feedback-network.js';
import type {
  PackedDualSpinCycleFeedbackNetworkRequest,
  compilePackedDualSpinCycleFeedbackNetwork,
} from './packed-dual-spin-cycle-feedback-network.js';
export type PackedDualSpinCycleFeedbackNetworkReport = ReturnType<
  typeof compilePackedDualSpinCycleFeedbackNetwork
>;
export function verifyPackedDualSpinCycleFeedbackNetwork(
  input: PackedDualSpinCycleFeedbackNetworkRequest,
  claimed: PackedDualSpinCycleFeedbackNetworkReport,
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
    const safe = (x: number, min: number) => Number.isSafeInteger(x) && x >= min;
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
      'packets' in r.architecture ||
      c.proofs.length !== r.jobs.length
    )
      return mismatch('Original dual-spin cycle network job or architecture population invalid');
    const proofs = [],
      ranked: Array<{
        i: number;
        packet: FiniteFtqcCycleFeedbackNetworkRequest['packets'][number];
      }> = [],
      integer = (v: bigint, min: bigint) => {
        if (v < min || v > BigInt(Number.MAX_SAFE_INTEGER))
          throw new RangeError('Original timing-bound packet exceeds integer range');
        return Number(v);
      };
    for (const [i, j] of r.jobs.entries()) {
      const proof = c.proofs[i]!,
        replay = verifyPackedDualSpinDecoderFeedbackArtifact(j.feedback, proof.artifact);
      if (
        proof.id !== j.id ||
        !replay.certificate ||
        Object.is(proof.artifact.certificate, null) ||
        Object.is(proof.artifact.certificate, undefined) ||
        JSON.stringify(replay) !== JSON.stringify(proof.replay)
      )
        return mismatch('Original independently replayed dual-spin portable decoder proof differs');
      const a = replay.certificate.admission,
        bitCount =
          proof.artifact.certificate.lookup.certificate.bytecodeRequest.policy.inputBitCount;
      const measurementReadyTick = integer(
          BigInt(j.originTick) + BigInt(a.recordAvailableTick),
          0n,
        ),
        decoderServiceTicks = integer(
          BigInt(j.declaredDecoderStartupTicks) + BigInt(a.lookupTiming.worstCaseLookupTicks),
          1n,
        ),
        syndromeBytes = integer(
          (BigInt(bitCount) + 7n) / 8n + BigInt(j.declaredSyndromeFrameOverheadBytes),
          1n,
        ),
        waitStartTick = integer(
          BigInt(measurementReadyTick) + BigInt(j.declaredWaitAfterRecordReadyTicks),
          0n,
        ),
        latestValidTick = integer(
          BigInt(j.originTick) + BigInt(j.feedback.latestDeclaredFeedbackCompleteTick),
          0n,
        );
      if (waitStartTick > latestValidTick)
        return mismatch('Original declared wait begins after deadline');
      ranked.push({
        i,
        packet: {
          id: j.id,
          measurementReadyTick,
          syndromeBytes,
          decoderServiceTicks,
          feedback: { bytes: j.declaredReturnFrameBytes, waitStartTick, latestValidTick },
        },
      });
      proofs.push({
        id: j.id,
        artifact: proof.artifact,
        replay,
        originalDetectorBitCount: bitCount,
        originalPortableServiceTicks: a.lookupTiming.worstCaseLookupTicks,
        riskCapCertified: a.riskCapCertified,
        standaloneDeclaredDeadlineMet: a.declaredFeedbackDeadlineMet,
      });
    }
    const networkRequest = {
      ...r.architecture,
      packets: ranked
        .sort((a, b) => a.packet.measurementReadyTick - b.packet.measurementReadyTick || a.i - b.i)
        .map((x) => x.packet),
    };
    if (JSON.stringify(networkRequest) !== JSON.stringify(c.networkRequest))
      return mismatch('Original derived syndrome payload, origin or controller service differs');
    const networkReplay = verifyFiniteFtqcCycleFeedbackNetwork(networkRequest, c.network);
    if (
      !networkReplay.certificate ||
      JSON.stringify(networkReplay) !== JSON.stringify(c.networkReplay)
    )
      return mismatch('Original independently replayed cycle architecture differs');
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
      },
      expected = {
        proofs,
        networkRequest,
        network: c.network,
        networkReplay,
        admission,
        actualPhysicalDecoderLatencyEstablished: false as const,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        physicalNetworkTimingEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-declared-dual-spin-cycle-feedback-network') ||
      !Object.is(
        p.scope,
        'finite-original-timed-dual-spin-portable-decoder-cycle-network-feedback-artifact',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original risk, shared cycle network or scope differs');
    return {
      status: 'verified-declared-dual-spin-cycle-feedback-network' as const,
      certificate: {
        artifactDigest: digest,
        admission,
        actualPhysicalDecoderLatencyEstablished: false as const,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        physicalNetworkTimingEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
