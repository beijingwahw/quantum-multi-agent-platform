/** Explicit finite FIFO decoder trace, with conservative integer timing bounds. */
export interface FaultTolerantPipelineBatch {
  readonly arrivalTick: number;
  readonly relativeFeedbackDeadlineTicks?: number;
}

export interface FaultTolerantPipelineProfile {
  readonly batches: readonly FaultTolerantPipelineBatch[];
  readonly initiationIntervalTicks: number;
  readonly completionLatencyTicks: number;
  readonly maxInFlight: number;
}

export interface FaultTolerantPipelineBudget {
  readonly maxWaitingBatches: number;
  readonly maxDrainTick: number;
}

export interface FaultTolerantPipelineDecision {
  readonly eligible: boolean;
  readonly reasons: readonly string[];
  readonly starts: readonly number[];
  readonly completions: readonly number[];
  readonly peakInFlight: number;
  readonly peakWaiting: number;
  readonly drainTick: number;
  readonly peakResponseTicks: number;
  readonly missedFeedbackBatchIndices: readonly number[];
}

function requireTick(value: number, label: string, positive = false): void {
  if (!Number.isSafeInteger(value) || value < (positive ? 1 : 0)) {
    throw new RangeError(`Invalid FT pipeline ${label}`);
  }
}

function addTicks(a: number, b: number): number {
  const sum = a + b;
  if (!Number.isSafeInteger(sum))
    throw new RangeError('FT pipeline time exceeds safe integer range');
  return sum;
}

/**
 * Earliest FIFO starts constrained by initiation gap and in-flight capacity.
 * Latency is a declared conservative end-to-end bound, not an average.
 * This models only the supplied finite arrival trace; it does not certify
 * decoder accuracy, hardware throughput, or unmodeled dependencies.
 */
export function evaluateFaultTolerantPipelineBudget(
  profile: FaultTolerantPipelineProfile,
  budget: FaultTolerantPipelineBudget,
): FaultTolerantPipelineDecision {
  requireTick(profile.initiationIntervalTicks, 'initiation interval', true);
  requireTick(profile.completionLatencyTicks, 'completion latency', true);
  requireTick(profile.maxInFlight, 'max in-flight', true);
  requireTick(budget.maxWaitingBatches, 'max waiting');
  requireTick(budget.maxDrainTick, 'max drain tick');
  const starts: number[] = [];
  const completions: number[] = [];
  const missedFeedbackBatchIndices: number[] = [];
  let peakResponseTicks = 0;
  let peakInFlight = 0;
  let completed = 0;
  let priorArrival = 0;
  for (const [i, batch] of profile.batches.entries()) {
    requireTick(batch.arrivalTick, 'arrival tick');
    if (batch.arrivalTick < priorArrival)
      throw new RangeError('FT pipeline arrivals must be sorted');
    priorArrival = batch.arrivalTick;
    if (batch.relativeFeedbackDeadlineTicks !== undefined)
      requireTick(batch.relativeFeedbackDeadlineTicks, 'feedback deadline');
    const start = Math.max(
      batch.arrivalTick,
      i === 0 ? 0 : addTicks(starts[i - 1]!, profile.initiationIntervalTicks),
      i < profile.maxInFlight ? 0 : completions[i - profile.maxInFlight]!,
    );
    const end = addTicks(start, profile.completionLatencyTicks);
    starts.push(start);
    completions.push(end);
    const response = end - batch.arrivalTick;
    peakResponseTicks = Math.max(peakResponseTicks, response);
    if (
      batch.relativeFeedbackDeadlineTicks !== undefined &&
      response > batch.relativeFeedbackDeadlineTicks
    ) {
      missedFeedbackBatchIndices.push(i);
    }
    while (completed < i && completions[completed]! <= start) completed++;
    peakInFlight = Math.max(peakInFlight, i + 1 - completed);
  }
  let peakWaiting = 0;
  let started = 0;
  for (const [i, batch] of profile.batches.entries()) {
    while (started < starts.length && starts[started]! <= batch.arrivalTick) started++;
    peakWaiting = Math.max(peakWaiting, i + 1 - started);
  }
  const drainTick = completions.at(-1) ?? 0;
  const reasons: string[] = [];
  if (peakWaiting > budget.maxWaitingBatches) reasons.push('waiting-capacity');
  if (drainTick > budget.maxDrainTick) reasons.push('drain-deadline');
  if (missedFeedbackBatchIndices.length > 0) reasons.push('feedback-deadline');
  return {
    eligible: reasons.length === 0,
    reasons,
    starts,
    completions,
    peakInFlight,
    peakWaiting,
    drainTick,
    peakResponseTicks,
    missedFeedbackBatchIndices,
  };
}
