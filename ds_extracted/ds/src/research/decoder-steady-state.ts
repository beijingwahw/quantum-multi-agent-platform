import { createHash } from 'node:crypto';
import type { DecoderWindowPipelineRequest } from './decoder-window-pipeline.js';
export interface DecoderSteadyStateRequest {
  readonly contextId: string;
  readonly modelDigest: string;
  readonly tickUnit: string;
  readonly syndromePeriodTicks: number;
  readonly reactionDeadlineTicks: number;
  readonly layers: DecoderWindowPipelineRequest['layers'];
}
const pos = (x: number) => Number.isSafeInteger(x) && x > 0;
const nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0;
const id = (s: string) => typeof s === 'string' && s.trim().length > 0;
const arr = (x: unknown): boolean => Array.isArray(x);
const ceil = (a: bigint, b: bigint) => (a + b - 1n) / b;
/** Exact regular-stream capacity and latency for the independent FIFO
 * window pipeline. The throughput test is initiation/in-flight/recurrent
 * capacity; lookahead and completion latencies belong to the separate
 * reaction endpoint. Stable regular stages have (left+right) retained rows. */
export function evaluateDecoderSteadyState(input: DecoderSteadyStateRequest) {
  const r = structuredClone(input);
  if (
    ![r.contextId, r.modelDigest, r.tickUnit].every(id) ||
    !pos(r.syndromePeriodTicks) ||
    !nonneg(r.reactionDeadlineTicks) ||
    !arr(r.layers) ||
    r.layers.length < 1 ||
    r.layers.length > 128
  )
    throw new RangeError('Invalid regular streaming decoder request');
  const p = BigInt(r.syndromePeriodTicks),
    ids = new Set<string>();
  let lookahead = 0n,
    latency = 0n;
  const layers = r.layers.map((l) => {
    const recurrent: unknown = l.recurrentState;
    if (
      !id(l.id) ||
      ids.has(l.id) ||
      !nonneg(l.leftRadius) ||
      !nonneg(l.rightRadius) ||
      !pos(l.initiationTicks) ||
      !pos(l.latencyTicks) ||
      !pos(l.maxInFlight) ||
      !nonneg(l.maxRetainedInputRows) ||
      typeof recurrent !== 'boolean'
    )
      throw new RangeError('Invalid regular decoder layer');
    ids.add(l.id);
    const d = BigInt(l.latencyTicks),
      ii = BigInt(l.initiationTicks),
      requiredConcurrent = ceil(d, p),
      capacity =
        ii <= p && BigInt(l.maxInFlight) >= requiredConcurrent && (!l.recurrentState || d <= p),
      rows = BigInt(l.leftRadius) + BigInt(l.rightRadius),
      buffer = rows <= BigInt(l.maxRetainedInputRows);
    lookahead += BigInt(l.rightRadius);
    latency += d;
    return {
      id: l.id,
      capacityAdmitted: capacity,
      requiredConcurrentRounds: requiredConcurrent.toString(),
      requiredRetainedInputRows: rows.toString(),
      retainedBufferAdmitted: buffer,
      serviceAndLookaheadTicks: (d + BigInt(l.rightRadius) * p).toString(),
    };
  });
  const throughputAdmitted = layers.every((l) => l.capacityAdmitted),
    response = lookahead * p + latency,
    bufferAdmitted = throughputAdmitted && layers.every((l) => l.retainedBufferAdmitted),
    reactionAdmitted = throughputAdmitted && response <= BigInt(r.reactionDeadlineTicks);
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    throughputAdmitted,
    bufferAdmitted,
    reactionAdmitted,
    exactStableLatencyTicks: throughputAdmitted ? response.toString() : null,
    lookaheadRounds: lookahead.toString(),
    layers,
    admitted: throughputAdmitted && bufferAdmitted && reactionAdmitted,
    scope: 'regular-infinite-stream-independent-fifo-window-capacity' as const,
    hardwareAccuracyOrThroughputProved: false as const,
  };
}
