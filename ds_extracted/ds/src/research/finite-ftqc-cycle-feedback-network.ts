import { createHash } from 'node:crypto';
export interface FtqcCycleLinkDeclaration {
  readonly bitsPerSecond: number;
  readonly propagationTicks: number;
}
export interface FtqcCycleSyndromePacket {
  readonly id: string;
  readonly measurementReadyTick: number;
  readonly syndromeBytes: number;
  readonly decoderServiceTicks: number;
  readonly feedback: {
    readonly bytes: number;
    readonly waitStartTick: number;
    readonly latestValidTick: number;
  } | null;
}
export interface FiniteFtqcCycleFeedbackNetworkRequest {
  readonly tickNanoseconds: number;
  readonly ingress: FtqcCycleLinkDeclaration;
  readonly egress: FtqcCycleLinkDeclaration;
  readonly decoderLanes: number;
  readonly runtimeProcessingDelayTicks: number;
  readonly packets: readonly FtqcCycleSyndromePacket[];
  readonly maximumWork: number;
}
export interface FtqcCycleFeedbackRow {
  readonly id: string;
  readonly ingressStartTick: string;
  readonly ingressTransmissionCompleteTick: string;
  readonly decoderReadyTick: string;
  readonly ingressQueueTicks: string;
  readonly decoderLane: number;
  readonly decoderStartTick: string;
  readonly decoderCompleteTick: string;
  readonly decoderQueueTicks: string;
  readonly feedback: null | {
    readonly runtimeReadyTick: string;
    readonly egressStartTick: string;
    readonly egressTransmissionCompleteTick: string;
    readonly validTick: string;
    readonly egressQueueTicks: string;
    readonly sequencerWaitTicks: string;
    readonly declaredDeadlineMet: boolean;
  };
}
const max = (a: bigint, b: bigint) => (a > b ? a : b);
/** Deterministic finite FIFO syndrome link, nonpreemptive FCFS decoder
 * lanes, and completion-ordered independent feedback link. Exact integer
 * serialization uses ceiling bytes-to-bits/tick. No steady-state,
 * physical decoder, network calibration or real execution claim. */
export function simulateFiniteFtqcCycleFeedbackNetwork(
  input: FiniteFtqcCycleFeedbackNetworkRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-declared-FTQC-cycle-FIFO-link-decoder-feedback-architecture-model' as const,
    safe = (x: number, min: number, max = Number.MAX_SAFE_INTEGER) =>
      Number.isSafeInteger(x) && x >= min && x <= max,
    validLink = (x: FtqcCycleLinkDeclaration) =>
      safe(x.bitsPerSecond, 1) && safe(x.propagationTicks, 0);
  if (
    !safe(r.tickNanoseconds, 1) ||
    !validLink(r.ingress) ||
    !validLink(r.egress) ||
    !safe(r.decoderLanes, 1, 256) ||
    !safe(r.runtimeProcessingDelayTicks, 0) ||
    !safe(r.maximumWork, 1, 100000000) ||
    !safe(r.packets.length, 1, 10000) ||
    new Set(r.packets.map((x) => x.id)).size !== r.packets.length
  )
    throw new RangeError('Invalid finite FTQC cycle architecture declaration');
  const n = r.packets.length,
    work = BigInt(n) * BigInt(n + r.decoderLanes + 20);
  if (work > BigInt(r.maximumWork))
    return {
      status: 'FTQC-cycle-feedback-declared-work-withheld' as const,
      scope,
      certificate: null,
    };
  for (const [i, x] of r.packets.entries()) {
    if (
      typeof x.id !== 'string' ||
      !x.id.trim() ||
      !safe(x.measurementReadyTick, 0) ||
      (i > 0 && r.packets[i - 1]!.measurementReadyTick > x.measurementReadyTick) ||
      !safe(x.syndromeBytes, 1) ||
      !safe(x.decoderServiceTicks, 1) ||
      (x.feedback !== null &&
        (!safe(x.feedback.bytes, 1) ||
          !safe(x.feedback.waitStartTick, 0) ||
          !safe(x.feedback.latestValidTick, x.feedback.waitStartTick) ||
          x.feedback.waitStartTick < x.measurementReadyTick))
    )
      throw new RangeError('Invalid original FIFO syndrome packet or feedback timing');
  }
  const serial = (bytes: number, link: FtqcCycleLinkDeclaration) => {
    const numerator = BigInt(bytes) * 8000000000n,
      denominator = BigInt(link.bitsPerSecond) * BigInt(r.tickNanoseconds);
    return (numerator + denominator - 1n) / denominator;
  };
  const laneFree = Array<bigint>(r.decoderLanes).fill(0n),
    draft: Array<Omit<FtqcCycleFeedbackRow, 'feedback'>> = [],
    returnJobs: Array<{ index: number; ready: bigint }> = [],
    feedback = new Map<number, NonNullable<FtqcCycleFeedbackRow['feedback']>>();
  let ingressFree = 0n,
    egressFree = 0n,
    maximumIngressLatency = 0n,
    maximumDecodeLatency = 0n,
    maximumFeedbackWait = 0n,
    maximumIngressQueue = 0n,
    maximumDecoderQueue = 0n,
    maximumEgressQueue = 0n,
    latestValid = 0n;
  for (const [index, x] of r.packets.entries()) {
    const a = BigInt(x.measurementReadyTick),
      start = max(a, ingressFree),
      end = start + serial(x.syndromeBytes, r.ingress),
      ready = end + BigInt(r.ingress.propagationTicks);
    ingressFree = end;
    const lane = laneFree.reduce((best, v, j) => (v < laneFree[best]! ? j : best), 0),
      decodeStart = max(ready, laneFree[lane]!),
      decodeEnd = decodeStart + BigInt(x.decoderServiceTicks);
    laneFree[lane] = decodeEnd;
    maximumIngressLatency = max(maximumIngressLatency, ready - a);
    maximumDecodeLatency = max(maximumDecodeLatency, decodeEnd - a);
    maximumIngressQueue = max(maximumIngressQueue, start - a);
    maximumDecoderQueue = max(maximumDecoderQueue, decodeStart - ready);
    draft.push({
      id: x.id,
      ingressStartTick: String(start),
      ingressTransmissionCompleteTick: String(end),
      decoderReadyTick: String(ready),
      ingressQueueTicks: String(start - a),
      decoderLane: lane,
      decoderStartTick: String(decodeStart),
      decoderCompleteTick: String(decodeEnd),
      decoderQueueTicks: String(decodeStart - ready),
    });
    if (x.feedback !== null)
      returnJobs.push({ index, ready: decodeEnd + BigInt(r.runtimeProcessingDelayTicks) });
  }
  returnJobs.sort((a, b) => (a.ready < b.ready ? -1 : a.ready > b.ready ? 1 : a.index - b.index));
  for (const job of returnJobs) {
    const x = r.packets[job.index]!.feedback!,
      start = max(job.ready, egressFree),
      end = start + serial(x.bytes, r.egress),
      valid = end + BigInt(r.egress.propagationTicks),
      wait = max(0n, valid - BigInt(x.waitStartTick));
    egressFree = end;
    maximumFeedbackWait = max(maximumFeedbackWait, wait);
    maximumEgressQueue = max(maximumEgressQueue, start - job.ready);
    latestValid = max(latestValid, valid);
    feedback.set(job.index, {
      runtimeReadyTick: String(job.ready),
      egressStartTick: String(start),
      egressTransmissionCompleteTick: String(end),
      validTick: String(valid),
      egressQueueTicks: String(start - job.ready),
      sequencerWaitTicks: String(wait),
      declaredDeadlineMet: valid <= BigInt(x.latestValidTick),
    });
  }
  const rows = draft.map((x, i) => ({ ...x, feedback: feedback.get(i) ?? null })),
    missedFeedbackIds = rows
      .filter((x) => x.feedback?.declaredDeadlineMet === false)
      .map((x) => x.id),
    certificate = {
      rows,
      requiredWork: String(work),
      maximumIngressLatencyTicks: String(maximumIngressLatency),
      maximumDecodeLatencyFromMeasurementTicks: String(maximumDecodeLatency),
      maximumSequencerWaitTicks: String(maximumFeedbackWait),
      maximumIngressQueueTicks: String(maximumIngressQueue),
      maximumDecoderQueueTicks: String(maximumDecoderQueue),
      maximumEgressQueueTicks: String(maximumEgressQueue),
      latestFeedbackValidTick: String(latestValid),
      missedFeedbackIds,
      allDeclaredFeedbackDeadlinesMet: missedFeedbackIds.length === 0,
      finiteDeclaredWorkloadOnly: true as const,
      realDecoderAlgorithmOrNoiseCalibrated: false as const,
      physicalNetworkTimingEstablished: false as const,
      hardwareExecuted: false as const,
    };
  return {
    status: 'simulated-declared-FTQC-cycle-feedback-network' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
