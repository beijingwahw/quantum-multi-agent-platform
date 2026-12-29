import { createHash } from 'node:crypto';
import { parseStreamingQecRoundCount } from './streaming-qec-periodic.js';
import type { StreamingQecCyclicRequest } from './streaming-qec-cyclic-maxplus.js';
export interface StreamingQecCertifiedCycleRequest extends Omit<
  StreamingQecCyclicRequest,
  'maxWork'
> {
  readonly feedbackDeadlineTicks: number;
  readonly maxExplicitRounds: number;
}
const pos = (x: number) => Number.isSafeInteger(x) && x > 0;
const nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0;
const id = (s: string) => typeof s === 'string' && s.trim().length > 0;
const max = (a: bigint, b: bigint) => (a > b ? a : b);
/** Deterministic repeated-pattern FIFO recurrence. At a block boundary,
 * equality of all five signed frontiers relative to the next release proves
 * future transition equivalence after translating absolute time. Only
 * declared per-round response/wait/deadline metrics are preserved; no
 * pending-queue census, stochastic profiles, shared resources or accuracy. */
export function evaluateStreamingQecCertifiedCycle(input: StreamingQecCertifiedCycleRequest) {
  const r = structuredClone(input),
    raw: unknown = r.pattern,
    res: unknown = r.resources;
  if (
    ![r.contextId, r.groundingProfileId, r.tickUnit].every(id) ||
    !nonneg(r.firstArrivalTick) ||
    !nonneg(r.feedbackDeadlineTicks) ||
    !Array.isArray(res) ||
    res.length !== 5 ||
    !r.resources.every(id) ||
    new Set(r.resources).size !== 5 ||
    !Array.isArray(raw) ||
    raw.length < 1 ||
    raw.length > 256 ||
    !pos(r.maxExplicitRounds) ||
    r.maxExplicitRounds > 100000
  )
    throw new RangeError('Invalid certified-cycle profile or explicit budget');
  const n = parseStreamingQecRoundCount(r.rounds),
    period = BigInt(r.pattern.length),
    blocks = n / period,
    tail = Number(n % period),
    pattern = r.pattern.map((x) => {
      const rawService: unknown = x.serviceTicks;
      if (
        !pos(x.gapAfterTicks) ||
        !Array.isArray(rawService) ||
        rawService.length !== 5 ||
        !x.serviceTicks.every(pos)
      )
        throw new RangeError('Invalid recurring QEC service pattern');
      return { gap: BigInt(x.gapAfterTicks), service: x.serviceTicks.map(BigInt) };
    }),
    blockGap = pattern.reduce((v, p) => v + p.gap, 0n),
    deadline = BigInt(r.feedbackDeadlineTicks);
  const peaks = Array<bigint>(5).fill(0n);
  let release = BigInt(r.firstArrivalTick),
    frontier = Array<bigint>(5).fill(0n),
    waits = Array<bigint>(5).fill(0n),
    busy = Array<bigint>(5).fill(0n),
    misses = 0n,
    maxResponse = 0n,
    explicit = 0,
    block = 0n,
    skipped = 0n;
  type Snapshot = { block: bigint; waits: bigint[]; busy: bigint[]; misses: bigint };
  const seen = new Map<string, Snapshot>();
  let certificate: {
    firstBlock: string;
    repeatBlock: string;
    cycleBlocks: string;
    skippedBlocks: string;
    normalizedFrontier: readonly string[];
    waitDelta: readonly string[];
    busyDelta: readonly string[];
    missDelta: string;
  } | null = null;
  function runRound(p: (typeof pattern)[number]) {
    if (explicit === r.maxExplicitRounds)
      throw new RangeError('No sufficient recurrence within explicit round budget');
    explicit++;
    let ready = release;
    for (let j = 0; j < 5; j++) {
      const start = max(ready, frontier[j]!),
        delay = start - ready,
        d = p.service[j]!;
      waits[j]! += delay;
      peaks[j] = max(peaks[j]!, delay);
      busy[j]! += d;
      ready = start + d;
      frontier[j] = ready;
    }
    const response = ready - release;
    maxResponse = max(maxResponse, response);
    if (response > deadline) misses++;
    release += p.gap;
  }
  while (block < blocks) {
    const normalized = frontier.map((v) => (v - release).toString()),
      key = JSON.stringify(normalized);
    const before = seen.get(key);
    if (before !== undefined && certificate === null) {
      const cycle = block - before.block,
        repetitions = (blocks - block) / cycle;
      if (repetitions > 0n) {
        const waitDelta = waits.map((v, j) => v - before.waits[j]!),
          busyDelta = busy.map((v, j) => v - before.busy[j]!),
          missDelta = misses - before.misses,
          advance = cycle * repetitions,
          translation = advance * blockGap;
        if (waitDelta.some((v) => v < 0n) || busyDelta.some((v) => v < 0n) || missDelta < 0n)
          throw new Error('Invalid recurrence metric delta');
        waits = waits.map((v, j) => v + waitDelta[j]! * repetitions);
        busy = busy.map((v, j) => v + busyDelta[j]! * repetitions);
        misses += missDelta * repetitions;
        frontier = frontier.map((v) => v + translation);
        release += translation;
        skipped = advance * period;
        certificate = {
          firstBlock: before.block.toString(),
          repeatBlock: block.toString(),
          cycleBlocks: cycle.toString(),
          skippedBlocks: advance.toString(),
          normalizedFrontier: normalized,
          waitDelta: waitDelta.map(String),
          busyDelta: busyDelta.map(String),
          missDelta: missDelta.toString(),
        };
        block += advance;
        continue;
      }
    } else if (certificate === null)
      seen.set(key, { block, waits: [...waits], busy: [...busy], misses });
    for (const p of pattern) runRound(p);
    block++;
  }
  for (let i = 0; i < tail; i++) runRound(pattern[i]!);
  if (BigInt(explicit) + skipped !== n || misses > n)
    throw new Error('Certified recurrence round or deadline metric conservation failed');
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    rounds: n.toString(),
    explicitRounds: explicit,
    skippedRounds: skipped.toString(),
    certificate,
    finalCompletionTick: frontier[4]!.toString(),
    finalStageFrontiers: frontier.map(String),
    totalStageQueueWaitTicks: waits.map(String),
    peakStageQueueWaitTicks: peaks.map(String),
    stageBusyTicks: busy.map(String),
    maximumResponseTicks: maxResponse.toString(),
    missedFeedbackRounds: misses.toString(),
    stageServiceEvents: (5n * n).toString(),
    exactDeclaredModelMetrics: true as const,
    scope: 'signed-frontier-recurrence-five-distinct-serial-fifo-stages' as const,
    pendingQueueCensusOrHardwareAccuracyProved: false as const,
  };
}
