import { createHash } from 'node:crypto';
export interface DecoderWindowPipelineRequest {
  readonly contextId: string;
  readonly modelDigest: string;
  readonly tickUnit: string;
  readonly roundArrivalTicks: readonly number[];
  readonly streamClosedTick: number;
  readonly feedbackDeadlineTicks: number;
  readonly layers: ReadonlyArray<{
    readonly id: string;
    readonly leftRadius: number;
    readonly rightRadius: number;
    readonly initiationTicks: number;
    readonly latencyTicks: number;
    readonly maxInFlight: number;
    readonly recurrentState: boolean;
    readonly maxRetainedInputRows: number;
  }>;
  readonly maxWork: number;
}
const id = (s: string) => typeof s === 'string' && s.trim().length > 0;
const nonneg = (n: number) => Number.isSafeInteger(n) && n >= 0;
const pos = (n: number) => nonneg(n) && n > 0;
const arr = (x: unknown): boolean => Array.isArray(x);
const max = (a: bigint, b: bigint) => (a > b ? a : b);
/** Rapids-inspired finite temporal-window pipeline. Every feature waits for
 * its latest input, including lookahead; tail zero padding requires explicit
 * stream closure. Independent stage resources with FIFO starts; recurrent
 * state waits for the prior output. Input buffer counted as half-open rows. */
export function evaluateDecoderWindowPipeline(input: DecoderWindowPipelineRequest) {
  const r = structuredClone(input);
  if (
    ![r.contextId, r.modelDigest, r.tickUnit].every(id) ||
    !arr(r.roundArrivalTicks) ||
    r.roundArrivalTicks.length < 1 ||
    r.roundArrivalTicks.length > 100000 ||
    !Array.from(r.roundArrivalTicks).every(nonneg) ||
    r.roundArrivalTicks.some((v, i) => i > 0 && v < r.roundArrivalTicks[i - 1]!) ||
    !nonneg(r.streamClosedTick) ||
    r.streamClosedTick < r.roundArrivalTicks.at(-1)! ||
    !nonneg(r.feedbackDeadlineTicks) ||
    !arr(r.layers) ||
    r.layers.length < 1 ||
    r.layers.length > 128 ||
    !pos(r.maxWork) ||
    r.maxWork > 20000000 ||
    r.roundArrivalTicks.length * r.layers.length * 8 > r.maxWork
  )
    throw new RangeError('Invalid bounded decoder temporal pipeline');
  const n = r.roundArrivalTicks.length,
    close = BigInt(r.streamClosedTick),
    ids = new Set<string>();
  let arrivals = r.roundArrivalTicks.map(BigInt),
    lookahead = 0;
  const reports = r.layers.map((l) => {
    const recurrence: unknown = l.recurrentState;
    if (
      !id(l.id) ||
      ids.has(l.id) ||
      !nonneg(l.leftRadius) ||
      !nonneg(l.rightRadius) ||
      l.leftRadius > 100000 ||
      l.rightRadius > 100000 ||
      !pos(l.initiationTicks) ||
      !pos(l.latencyTicks) ||
      !pos(l.maxInFlight) ||
      !nonneg(l.maxRetainedInputRows) ||
      typeof recurrence !== 'boolean'
    )
      throw new RangeError('Invalid decoder temporal layer');
    ids.add(l.id);
    lookahead += l.rightRadius;
    const starts: bigint[] = [],
      ends: bigint[] = [];
    let peakInFlight = 0,
      completed = 0;
    for (let i = 0; i < n; i++) {
      const last = i + l.rightRadius,
        source = arrivals[Math.min(n - 1, last)]!;
      let start = last >= n ? max(source, close) : source;
      if (i > 0) start = max(start, starts[i - 1]! + BigInt(l.initiationTicks));
      if (l.recurrentState && i > 0) start = max(start, ends[i - 1]!);
      if (i >= l.maxInFlight) start = max(start, ends[i - l.maxInFlight]!);
      starts.push(start);
      ends.push(start + BigInt(l.latencyTicks));
      while (completed < i && ends[completed]! <= start) completed++;
      peakInFlight = Math.max(peakInFlight, i + 1 - completed);
    }
    // Each exact input row remains live from arrival until the last dependent
    // output starts. Ordered equal-time releases occur before arrivals.
    let retained = 0,
      peakBuffer = 0,
      releaseIndex = 0;
    const lastUses = arrivals.map((_v, i) => starts[Math.min(n - 1, i + l.leftRadius)]!);
    for (let i = 0; i < n; i++) {
      const t = arrivals[i]!;
      while (releaseIndex < i && lastUses[releaseIndex]! <= t) {
        if (lastUses[releaseIndex]! > arrivals[releaseIndex]!) retained--;
        releaseIndex++;
      }
      if (lastUses[i]! > t) retained++;
      peakBuffer = Math.max(peakBuffer, retained);
    }
    const report = {
      id: l.id,
      starts: starts.map(String),
      completions: ends.map(String),
      peakInFlight,
      peakRetainedInputRows: peakBuffer,
      bufferAdmitted: peakBuffer <= l.maxRetainedInputRows,
    };
    arrivals = ends;
    return report;
  });
  const responses = arrivals.map((v, i) => v - BigInt(r.roundArrivalTicks[i]!)),
    missed = responses.flatMap((v, i) => (v > BigInt(r.feedbackDeadlineTicks) ? [i] : [])),
    peak = responses.reduce(max, 0n);
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    lookaheadRounds: lookahead,
    layers: reports,
    feedbackCompletionTicks: arrivals.map(String),
    peakResponseTicks: peak.toString(),
    missedRoundIndices: missed,
    admitted: reports.every((l) => l.bufferAdmitted) && missed.length === 0,
    scope: 'finite-declared-window-causal-fifo-and-retained-input-buffer' as const,
    hardwareDecoderAccuracyOrLatencyProved: false as const,
  };
}
