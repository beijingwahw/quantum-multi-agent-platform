import { createHash } from 'node:crypto';
import { parseStreamingQecRoundCount } from './streaming-qec-periodic.js';
export interface StreamingQecCyclicRequest {
  readonly contextId: string;
  readonly groundingProfileId: string;
  readonly tickUnit: string;
  readonly rounds: number | string;
  readonly firstArrivalTick: number;
  readonly resources: readonly [string, string, string, string, string];
  readonly pattern: ReadonlyArray<{
    readonly gapAfterTicks: number;
    readonly serviceTicks: readonly [number, number, number, number, number];
  }>;
  readonly maxWork: number;
}
type Val = bigint | null;
type Matrix = Val[][];
const D = 6;
const max = (a: Val, b: Val): Val => (a === null ? b : b === null ? a : a > b ? a : b);
const plus = (a: Val, b: Val): Val => (a === null || b === null ? null : a + b);
const id = (s: string) => typeof s === 'string' && s.trim().length > 0;
const pos = (n: number) => Number.isSafeInteger(n) && n > 0;
const nonneg = (n: number) => Number.isSafeInteger(n) && n >= 0;
const identity = () =>
  Array.from({ length: D }, (_, i) =>
    Array.from({ length: D }, (_, j): Val => (i === j ? 0n : null)),
  );
/** Exact max-plus powering for repeated heterogeneous service/gap profiles
 * on five independent serial FIFO stages. Preserves final frontiers and
 * service totals only, not per-round latency/queue/deadline distributions. */
export function evaluateStreamingQecCyclic(input: StreamingQecCyclicRequest) {
  const r = structuredClone(input),
    raw: unknown = r.pattern,
    res: unknown = r.resources;
  if (
    ![r.contextId, r.groundingProfileId, r.tickUnit].every(id) ||
    !nonneg(r.firstArrivalTick) ||
    !Array.isArray(res) ||
    res.length !== 5 ||
    !r.resources.every(id) ||
    new Set(r.resources).size !== 5 ||
    !Array.isArray(raw) ||
    raw.length < 1 ||
    raw.length > 256 ||
    !pos(r.maxWork) ||
    r.maxWork > 20000000
  )
    throw new RangeError('Invalid bounded cyclic QEC recurrence model');
  const n = parseStreamingQecRoundCount(r.rounds),
    period = BigInt(r.pattern.length),
    blocks = n / period,
    tail = Number(n % period);
  let work = 0,
    multiplies = 0;
  const charge = (v: number) => {
    work += v;
    if (work > r.maxWork) throw new RangeError('Max-plus recurrence work exhausted');
  };
  function multiply(a: Matrix, b: Matrix): Matrix {
    charge(D ** 3);
    multiplies++;
    return Array.from({ length: D }, (_, i) =>
      Array.from({ length: D }, (_, j) => {
        let v: Val = null;
        for (let k = 0; k < D; k++) v = max(v, plus(a[i]![k]!, b[k]![j]!));
        return v;
      }),
    );
  }
  const matrices = r.pattern.map((x) => {
    const rawServices: unknown = x.serviceTicks;
    if (
      !pos(x.gapAfterTicks) ||
      !Array.isArray(rawServices) ||
      rawServices.length !== 5 ||
      !x.serviceTicks.every(pos)
    )
      throw new RangeError('Invalid cyclic service pattern');
    charge(D * D);
    const rows: Matrix = [
      Array.from({ length: D }, (_, i): Val => (i === 0 ? BigInt(x.gapAfterTicks) : null)),
    ];
    let previous = Array.from({ length: D }, (_, i): Val => (i === 0 ? 0n : null));
    for (let j = 1; j < D; j++) {
      const d = BigInt(x.serviceTicks[j - 1]!);
      previous = previous.map((v, i) => plus(max(v, i === j ? 0n : null), d));
      rows.push(previous);
    }
    return rows;
  });
  let base = identity();
  for (const matrix of matrices) base = multiply(matrix, base);
  let powered = identity(),
    left = blocks;
  while (left > 0n) {
    if ((left & 1n) !== 0n) powered = multiply(base, powered);
    left >>= 1n;
    if (left > 0n) base = multiply(base, base);
  }
  for (let j = 0; j < tail; j++) powered = multiply(matrices[j]!, powered);
  const initial = [BigInt(r.firstArrivalTick), 0n, 0n, 0n, 0n, 0n],
    frontier = powered.map((row) => {
      let v: Val = null;
      for (let j = 0; j < D; j++) v = max(v, plus(row[j]!, initial[j]!));
      if (v === null) throw new Error('Unreachable cyclic frontier');
      return v;
    });
  charge(D * D);
  let totalGap = 0n;
  const busy = Array.from({ length: 5 }, () => 0n);
  for (const [i, x] of r.pattern.entries()) {
    const repeats = blocks + (i < tail ? 1n : 0n);
    totalGap += repeats * BigInt(x.gapAfterTicks);
    for (let j = 0; j < 5; j++) busy[j]! += repeats * BigInt(x.serviceTicks[j]!);
  }
  if (frontier[0] !== initial[0]! + totalGap || busy.some((v, j) => v > frontier[j + 1]!))
    throw new Error('Cyclic max-plus conservation failed');
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    rounds: n.toString(),
    periodBlocks: blocks.toString(),
    tailRounds: tail,
    nextArrivalTick: frontier[0].toString(),
    finalCompletionTick: frontier[5]!.toString(),
    finalStageFrontiers: frontier.slice(1).map(String),
    stageBusyTicks: busy.map(String),
    stageServiceEvents: (5n * n).toString(),
    matrixMultiplications: multiplies,
    work,
    scope: 'cyclic-five-distinct-serial-resource-max-plus-frontiers' as const,
    perRoundLatencyOrDeadlineMetricsProved: false as const,
    hardwareThroughputOrDecoderAccuracyProved: false as const,
  };
}
