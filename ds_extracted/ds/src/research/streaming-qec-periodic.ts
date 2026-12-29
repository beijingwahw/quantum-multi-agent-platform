import { createHash } from 'node:crypto';
const stageNames = [
  'readout',
  'syndrome-transfer',
  'decode',
  'feedback-transfer',
  'controller-apply',
] as const;
type StageName = (typeof stageNames)[number];
export interface StreamingQecPeriodicRequest {
  readonly contextId: string;
  readonly groundingProfileId: string;
  readonly tickUnit: string;
  readonly rounds: number | string;
  readonly firstArrivalTick: number;
  readonly periodTicks: number;
  readonly feedbackDeadlineTicks: number;
  readonly stages: ReadonlyArray<{
    readonly stage: StageName;
    readonly resourceId: string;
    readonly serviceTicks: number;
  }>;
}
const nonneg = (n: number) => Number.isSafeInteger(n) && n >= 0;
const pos = (n: number) => nonneg(n) && n > 0;
const id = (s: string) => typeof s === 'string' && s.trim().length > 0;
const max = (a: bigint, b: bigint) => (a > b ? a : b);
export function parseStreamingQecRoundCount(raw: number | string) {
  if (
    (typeof raw !== 'number' && typeof raw !== 'string') ||
    (typeof raw === 'number' && !pos(raw)) ||
    (typeof raw === 'string' && !/^[1-9][0-9]{0,19}$/.test(raw))
  )
    throw new RangeError('Invalid bounded recurrence round count');
  const n = BigInt(raw);
  if (n <= 0n || n > 2n ** 64n - 1n) throw new RangeError('Invalid bounded recurrence round count');
  return n;
}
/** Exact restricted homogeneous, periodic FIFO tandem with five distinct
 * serial resources. The max-plus stride for stage j is max(cadence,s_1..s_j).
 * No unmodeled sharing/backpressure or stochastic duration is certified.
 * Inspired by StreamingQEC arXiv:2607.13351v1 certified recurrence. */
export function evaluateStreamingQecPeriodic(input: StreamingQecPeriodicRequest) {
  const r = structuredClone(input),
    raw: unknown = r.stages;
  if (
    ![r.contextId, r.groundingProfileId, r.tickUnit].every(id) ||
    !nonneg(r.firstArrivalTick) ||
    !pos(r.periodTicks) ||
    !nonneg(r.feedbackDeadlineTicks) ||
    !Array.isArray(raw) ||
    raw.length !== stageNames.length
  )
    throw new RangeError('Invalid homogeneous QEC recurrence model');
  const n = parseStreamingQecRoundCount(r.rounds),
    p = BigInt(r.periodTicks),
    first = BigInt(r.firstArrivalTick),
    resources = new Set<string>();
  let offset = 0n,
    stride = p,
    totalWait = 0n;
  const stages = r.stages.map((s, j) => {
    if (
      s.stage !== stageNames[j] ||
      !id(s.resourceId) ||
      resources.has(s.resourceId) ||
      !pos(s.serviceTicks)
    )
      throw new RangeError(
        'Recurrence requires distinct serial resources and complete ordered stages',
      );
    resources.add(s.resourceId);
    const service = BigInt(s.serviceTicks),
      priorStride = stride,
      arrival = first + offset;
    stride = max(stride, service);
    const growth = stride - priorStride,
      wait = (growth * n * (n - 1n)) / 2n;
    offset += service;
    totalWait += wait;
    // The exact start recurrence for i>=1 is max(A+iBprev,
    // A+(i-1)Bcur+s). If Bprev>=s, first term dominates; otherwise
    // the second equals A+iBcur and dominates. First round starts at A.
    return {
      stage: s.stage,
      resourceId: s.resourceId,
      firstArrivalTick: arrival.toString(),
      arrivalStrideTicks: priorStride.toString(),
      firstStartTick: arrival.toString(),
      startStrideTicks: stride.toString(),
      firstCompletionTick: (first + offset).toString(),
      lastCompletionTick: (first + offset + (n - 1n) * stride).toString(),
      busyTicks: (n * service).toString(),
      totalQueueWaitTicks: wait.toString(),
      peakQueueWaitTicks: ((n - 1n) * growth).toString(),
      peakWaitingRounds: (n - 1n - ((n - 1n) * priorStride) / stride).toString(),
    };
  });
  const growth = stride - p,
    deadline = BigInt(r.feedbackDeadlineTicks),
    firstMiss = offset > deadline ? 0n : growth === 0n ? n : (deadline - offset) / growth + 1n,
    misses = firstMiss >= n ? 0n : n - firstMiss,
    lastArrival = first + (n - 1n) * p,
    firstCompletion = first + offset,
    completedAtLastArrival =
      lastArrival < firstCompletion ? 0n : (lastArrival - firstCompletion) / stride + 1n;
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    rounds: n.toString(),
    exactEventCount: (5n * n).toString(),
    closedFormStageEvaluations: 5,
    stages,
    finalCompletionTick: (firstCompletion + (n - 1n) * stride).toString(),
    completionStrideTicks: stride.toString(),
    maximumResponseTicks: (offset + (n - 1n) * growth).toString(),
    totalQueueWaitTicks: totalWait.toString(),
    peakEndToEndOutstandingRounds: (n - completedAtLastArrival).toString(),
    missedFeedbackRounds: misses.toString(),
    firstMissedRoundIndex: misses === 0n ? null : firstMiss.toString(),
    scope: 'homogeneous-periodic-five-stage-distinct-serial-resource-fifo' as const,
    exactDeclaredModelMetrics: true as const,
    hardwareThroughputOrDecoderAccuracyProved: false as const,
  };
}
