import { createHash } from 'node:crypto';
import type {
  FiniteFtqcCycleFeedbackNetworkRequest,
  FtqcCycleFeedbackRow,
  FtqcCycleLinkDeclaration,
  simulateFiniteFtqcCycleFeedbackNetwork,
} from './finite-ftqc-cycle-feedback-network.js';
export type FiniteFtqcCycleFeedbackNetworkReport = ReturnType<
  typeof simulateFiniteFtqcCycleFeedbackNetwork
>;
/** Independent recurrence from the original packet sequence: reconstruct
 * each prior lane completion by scanning prior replay rows, and each
 * feedback start from the original completion-ranked set. */
export function verifyFiniteFtqcCycleFeedbackNetwork(
  input: FiniteFtqcCycleFeedbackNetworkRequest,
  claimed: FiniteFtqcCycleFeedbackNetworkReport,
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
    const safe = (x: number, min: number, max = Number.MAX_SAFE_INTEGER) =>
        Number.isSafeInteger(x) && x >= min && x <= max,
      link = (x: FtqcCycleLinkDeclaration) =>
        safe(x.bitsPerSecond, 1) && safe(x.propagationTicks, 0),
      n = r.packets.length;
    if (
      !safe(r.tickNanoseconds, 1) ||
      !link(r.ingress) ||
      !link(r.egress) ||
      !safe(r.decoderLanes, 1, 256) ||
      !safe(r.runtimeProcessingDelayTicks, 0) ||
      !safe(r.maximumWork, 1, 100000000) ||
      !safe(n, 1, 10000) ||
      new Set(r.packets.map((x) => x.id)).size !== n
    )
      return mismatch('Original FTQC cycle declaration invalid');
    const work = BigInt(n) * BigInt(n + r.decoderLanes + 20);
    if (work > BigInt(r.maximumWork) || c.rows.length !== n)
      return mismatch('Original FTQC cycle work or packet population differs');
    const serialization = (bytes: number, l: FtqcCycleLinkDeclaration) => {
        const x = BigInt(bytes) * 8n * 1000000000n,
          d = BigInt(l.bitsPerSecond) * BigInt(r.tickNanoseconds);
        return x / d + (x % d === 0n ? 0n : 1n);
      },
      later = (a: bigint, b: bigint) => (a < b ? b : a),
      maxValues = (v: bigint[]) => v.reduce((a, b) => (a < b ? b : a), 0n);
    const rows: FtqcCycleFeedbackRow[] = [],
      state: Array<{
        lane: number;
        measurement: bigint;
        ingressStart: bigint;
        ingressEnd: bigint;
        ready: bigint;
        decodeStart: bigint;
        decodeEnd: bigint;
      }> = [],
      feedbackJobs: Array<{ i: number; ready: bigint }> = [];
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
        return mismatch('Original FIFO syndrome packet or feedback timing invalid');
      const measurement = BigInt(x.measurementReadyTick),
        ingressStart = later(measurement, state.at(-1)?.ingressEnd ?? 0n),
        ingressEnd = ingressStart + serialization(x.syndromeBytes, r.ingress),
        ready = ingressEnd + BigInt(r.ingress.propagationTicks);
      const prior = new Map<number, bigint>();
      for (let j = state.length - 1; j >= 0; j--) {
        const v = state[j]!;
        if (!prior.has(v.lane)) prior.set(v.lane, v.decodeEnd);
        if (prior.size === r.decoderLanes) break;
      }
      const best = Array.from({ length: r.decoderLanes }, (_, lane) => ({
          lane,
          available: prior.get(lane) ?? 0n,
        })).sort((a, b) =>
          a.available < b.available ? -1 : a.available > b.available ? 1 : a.lane - b.lane,
        )[0]!,
        decodeStart = later(ready, best.available),
        decodeEnd = decodeStart + BigInt(x.decoderServiceTicks);
      state.push({
        lane: best.lane,
        measurement,
        ingressStart,
        ingressEnd,
        ready,
        decodeStart,
        decodeEnd,
      });
      rows.push({
        id: x.id,
        ingressStartTick: String(ingressStart),
        ingressTransmissionCompleteTick: String(ingressEnd),
        decoderReadyTick: String(ready),
        ingressQueueTicks: String(ingressStart - measurement),
        decoderLane: best.lane,
        decoderStartTick: String(decodeStart),
        decoderCompleteTick: String(decodeEnd),
        decoderQueueTicks: String(decodeStart - ready),
        feedback: null,
      });
      if (x.feedback !== null)
        feedbackJobs.push({ i, ready: decodeEnd + BigInt(r.runtimeProcessingDelayTicks) });
    }
    const pending = [...feedbackJobs],
      returnState: Array<{
        ready: bigint;
        start: bigint;
        end: bigint;
        valid: bigint;
        wait: bigint;
      }> = [],
      missed = new Set<number>();
    // Select each next ready feedback independently rather than sorting a
    // producer-supplied schedule. The finite O(n²) work is explicitly capped.
    while (pending.length) {
      const next = pending.reduce(
          (best, v, j) =>
            v.ready < pending[best]!.ready ||
            (v.ready === pending[best]!.ready && v.i < pending[best]!.i)
              ? j
              : best,
          0,
        ),
        job = pending.splice(next, 1)[0]!,
        x = r.packets[job.i]!.feedback!,
        start = later(job.ready, returnState.at(-1)?.end ?? 0n),
        end = start + serialization(x.bytes, r.egress),
        valid = end + BigInt(r.egress.propagationTicks),
        wait = later(0n, valid - BigInt(x.waitStartTick)),
        declaredDeadlineMet = valid <= BigInt(x.latestValidTick);
      returnState.push({ ready: job.ready, start, end, valid, wait });
      rows[job.i] = {
        ...rows[job.i]!,
        feedback: {
          runtimeReadyTick: String(job.ready),
          egressStartTick: String(start),
          egressTransmissionCompleteTick: String(end),
          validTick: String(valid),
          egressQueueTicks: String(start - job.ready),
          sequencerWaitTicks: String(wait),
          declaredDeadlineMet,
        },
      };
      if (!declaredDeadlineMet) missed.add(job.i);
    }
    const missedFeedbackIds = r.packets.filter((_, i) => missed.has(i)).map((x) => x.id),
      expected = {
        rows,
        requiredWork: String(work),
        maximumIngressLatencyTicks: String(maxValues(state.map((v) => v.ready - v.measurement))),
        maximumDecodeLatencyFromMeasurementTicks: String(
          maxValues(state.map((v) => v.decodeEnd - v.measurement)),
        ),
        maximumSequencerWaitTicks: String(maxValues(returnState.map((v) => v.wait))),
        maximumIngressQueueTicks: String(
          maxValues(state.map((v) => v.ingressStart - v.measurement)),
        ),
        maximumDecoderQueueTicks: String(maxValues(state.map((v) => v.decodeStart - v.ready))),
        maximumEgressQueueTicks: String(maxValues(returnState.map((v) => v.start - v.ready))),
        latestFeedbackValidTick: String(maxValues(returnState.map((v) => v.valid))),
        missedFeedbackIds,
        allDeclaredFeedbackDeadlinesMet: missedFeedbackIds.length === 0,
        finiteDeclaredWorkloadOnly: true as const,
        realDecoderAlgorithmOrNoiseCalibrated: false as const,
        physicalNetworkTimingEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'simulated-declared-FTQC-cycle-feedback-network') ||
      !Object.is(
        p.scope,
        'finite-declared-FTQC-cycle-FIFO-link-decoder-feedback-architecture-model',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Independent original cycle network and feedback ledger differs');
    return {
      status: 'verified-declared-FTQC-cycle-feedback-network' as const,
      certificate: { ...expected, artifactDigest: digest },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
