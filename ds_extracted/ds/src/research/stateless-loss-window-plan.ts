/** Causal finite stateless loss-aware windows, arXiv:2612.16311v1 Sec IV.1. */
import { createHash } from 'node:crypto';

export interface StatelessLossWindowRequest {
  readonly contextId: string;
  readonly modelDigest: string;
  readonly tickUnit: string;
  readonly rounds: ReadonlyArray<{
    readonly readoutTick: number;
    readonly syndromeReadyTick: number;
    readonly heraldReadyTick: number;
  }>;
  readonly terminalReadoutTick: number;
  readonly terminalReadyTick: number;
  readonly coreRounds: number;
  readonly leftContextRounds: number;
  readonly rightContextRounds: number;
  readonly mergeShortFinalCore: boolean;
  readonly workerCount: number;
  readonly inferenceTicks: number;
  readonly feedbackDeadlineTicks: number;
  readonly schedule: 'core-order-fifo' | 'ready-window-first';
  readonly maxLiveInputRows: number;
  readonly maxPendingResults: number;
  readonly maxWork: number;
}
const valid = (n: number, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(n) && n >= min && n <= max;
const id = (s: string) => typeof s === 'string' && s.trim().length > 0;
const maximum = (a: bigint, b: bigint) => (a > b ? a : b);
const hash = (o: unknown) => createHash('sha256').update(JSON.stringify(o)).digest('hex');

interface RowInterval {
  readonly start: bigint;
  readonly end: bigint;
  readonly rows: number;
}
function peakRows(intervals: readonly RowInterval[]) {
  const changes: Array<{ t: bigint; delta: number }> = [];
  for (const r of intervals) {
    if (r.start > r.end || !valid(r.rows)) throw new Error('Invalid window retention interval');
    if (r.start === r.end || r.rows === 0) continue;
    changes.push({ t: r.start, delta: r.rows }, { t: r.end, delta: -r.rows });
  }
  changes.sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : a.delta - b.delta));
  let rows = 0,
    peak = 0;
  for (const e of changes) {
    rows += e.delta;
    if (rows < 0) throw new Error('Window retention accounting lost a row');
    peak = Math.max(rows, peak);
  }
  if (rows !== 0) throw new Error('Window retention accounting not closed');
  return peak;
}

/** Exclusive contiguous core ownership and overlapping read-only context.
 * Readiness is the latest actual syndrome/herald availability, not just the
 * last round index; a truncated right buffer requires stream termination.
 * Account raw retained rows, per-worker copies and in-order commit backlog. */
export function planStatelessLossWindows(input: StatelessLossWindowRequest) {
  const r = structuredClone(input),
    mode: unknown = r.schedule,
    n = r.rounds.length;
  if (
    ![r.contextId, r.modelDigest, r.tickUnit].every(id) ||
    !valid(n, 1, 100000) ||
    !valid(r.coreRounds, 1, 100000) ||
    !valid(r.leftContextRounds, 0, 100000) ||
    !valid(r.rightContextRounds, 0, 100000) ||
    typeof r.mergeShortFinalCore !== 'boolean' ||
    !valid(r.workerCount, 1, 64) ||
    !valid(r.inferenceTicks, 1) ||
    !valid(r.feedbackDeadlineTicks) ||
    !valid(r.maxLiveInputRows) ||
    !valid(r.maxPendingResults) ||
    !valid(r.maxWork, 1, 2_000_000) ||
    (mode !== 'core-order-fifo' && mode !== 'ready-window-first') ||
    !valid(r.terminalReadoutTick) ||
    !valid(r.terminalReadyTick, r.terminalReadoutTick)
  )
    throw new RangeError('Invalid bounded stateless loss window context');
  let prior = 0,
    work = 0;
  const rounds = r.rounds.map((x) => {
    if (
      !valid(x.readoutTick, prior) ||
      !valid(x.syndromeReadyTick, x.readoutTick) ||
      !valid(x.heraldReadyTick, x.readoutTick)
    )
      throw new RangeError('Invalid round readout or delayed evidence chronology');
    prior = x.readoutTick;
    return {
      readout: BigInt(x.readoutTick),
      syndrome: BigInt(x.syndromeReadyTick),
      herald: BigInt(x.heraldReadyTick),
    };
  });
  if (r.terminalReadoutTick < prior)
    throw new RangeError('Terminal readout precedes stream rounds');
  const charge = (k = 1) => {
    if (k > r.maxWork - work) throw new RangeError('Stateless window work budget exceeded');
    work += k;
  };
  const terminal = BigInt(r.terminalReadyTick),
    close = BigInt(r.terminalReadoutTick),
    service = BigInt(r.inferenceTicks);
  interface Window {
    id: number;
    coreStart: number;
    coreEnd: number;
    contextStart: number;
    contextEnd: number;
    terminal: boolean;
    ready: bigint;
    deadline: bigint;
    inputRows: number;
    worker: number;
    start: bigint;
    end: bigint;
    commit: bigint;
  }
  const windows: Window[] = [];
  for (let start = 0; start < n;) {
    const remaining = n - start,
      final = remaining <= r.coreRounds || (r.mergeShortFinalCore && remaining < 2 * r.coreRounds);
    const end = final ? n : start + r.coreRounds,
      contextStart = Math.max(0, start - r.leftContextRounds),
      contextEnd = Math.min(n, end + r.rightContextRounds);
    charge(contextEnd - contextStart + 1);
    let ready = 0n;
    for (let i = contextStart; i < contextEnd; i++)
      ready = maximum(ready, maximum(rounds[i]!.syndrome, rounds[i]!.herald));
    if (end + r.rightContextRounds > n) ready = maximum(ready, close);
    if (final) ready = maximum(ready, terminal);
    windows.push({
      id: windows.length,
      coreStart: start,
      coreEnd: end,
      contextStart,
      contextEnd,
      terminal: final,
      ready,
      deadline: (final ? close : rounds[end - 1]!.readout) + BigInt(r.feedbackDeadlineTicks),
      inputRows: 2 * (contextEnd - contextStart) + (final ? 1 : 0),
      worker: -1,
      start: 0n,
      end: 0n,
      commit: 0n,
    });
    start = end;
  }
  const order =
    r.schedule === 'core-order-fifo'
      ? [...windows]
      : [...windows].sort((a, b) => (a.ready < b.ready ? -1 : a.ready > b.ready ? 1 : a.id - b.id));
  const workerFree = Array<bigint>(r.workerCount).fill(0n);
  let lastStart = 0n;
  for (const w of order) {
    charge(workerFree.length);
    let worker = 0;
    for (let j = 1; j < workerFree.length; j++)
      if (workerFree[j]! < workerFree[worker]!) worker = j;
    w.worker = worker;
    w.start = maximum(lastStart, maximum(w.ready, workerFree[worker]!));
    w.end = w.start + service;
    workerFree[worker] = w.end;
    lastStart = w.start;
  }
  const syndromeLast = Array<bigint>(n).fill(0n),
    heraldLast = Array<bigint>(n).fill(0n),
    raw: RowInterval[] = [],
    copies: RowInterval[] = [],
    pending: RowInterval[] = [];
  let priorCommit = 0n,
    terminalLast = 0n;
  for (const w of windows) {
    charge(w.contextEnd - w.contextStart + 1);
    for (let i = w.contextStart; i < w.contextEnd; i++) {
      syndromeLast[i] = maximum(syndromeLast[i]!, w.start);
      heraldLast[i] = maximum(heraldLast[i]!, w.start);
    }
    if (w.terminal) terminalLast = w.start;
    copies.push({ start: w.start, end: w.end, rows: w.inputRows });
    w.commit = maximum(priorCommit, w.end);
    priorCommit = w.commit;
    pending.push({ start: w.end, end: w.commit, rows: 1 });
  }
  for (let i = 0; i < n; i++) {
    charge(1);
    raw.push(
      { start: rounds[i]!.syndrome, end: syndromeLast[i]!, rows: 1 },
      { start: rounds[i]!.herald, end: heraldLast[i]!, rows: 1 },
    );
  }
  raw.push({ start: terminal, end: terminalLast, rows: 1 });
  const peakRaw = peakRows(raw),
    peakCopied = peakRows(copies),
    peakLive = peakRows([...raw, ...copies]),
    peakPending = peakRows(pending);
  const misses = windows.filter((w) => w.commit > w.deadline).map((w) => w.id);
  return {
    planDigest: hash(r),
    contextId: r.contextId,
    modelDigest: r.modelDigest,
    roundCount: n,
    work,
    windows: windows.map((w) => ({
      id: w.id,
      coreStart: w.coreStart,
      coreEndExclusive: w.coreEnd,
      contextStart: w.contextStart,
      contextEndExclusive: w.contextEnd,
      includesTerminalReadout: w.terminal,
      readyTick: w.ready.toString(),
      startTick: w.start.toString(),
      completionTick: w.end.toString(),
      commitTick: w.commit.toString(),
      deadlineTick: w.deadline.toString(),
      worker: w.worker,
      inputRows: w.inputRows,
    })),
    schedule: r.schedule,
    finalCommitTick: priorCommit.toString(),
    missedWindowIds: misses,
    peakRawRetainedRows: peakRaw,
    peakInFlightCopiedRows: peakCopied,
    peakCombinedInputRows: peakLive,
    peakPendingWindowResults: peakPending,
    admitted:
      misses.length === 0 && peakLive <= r.maxLiveInputRows && peakPending <= r.maxPendingResults,
    exactExclusiveCoreCoverage: true as const,
    statelessInferenceAssumed: true as const,
    measuredDecoderLatencyOrAccuracyCertified: false as const,
  };
}
