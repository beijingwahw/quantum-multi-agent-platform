/** QShell-inspired serial decoder service policy audit. Exact finite
 * hyperperiod replay for declared periodic arrivals and nonpreemptive
 * worst-case costs; not a sporadic-task theorem or hardware timing proof. */
import { createHash } from 'node:crypto';
export interface PeriodicDecoderRequest {
  readonly contextId: string;
  readonly tickUnit: string;
  readonly contexts: ReadonlyArray<{
    readonly id: string;
    readonly periodTicks: number;
    readonly phaseTicks: number;
    readonly serviceTicks: number;
    readonly deadlineTicks: number;
  }>;
  readonly maxHyperperiodTicks: number;
  readonly maxJobs: number;
}
export interface PeriodicDecoderRecord {
  readonly contextId: string;
  readonly sequence: number;
  readonly release: number;
  readonly deadline: number;
  readonly start: number;
  readonly end: number;
}
type Job = Omit<PeriodicDecoderRecord, 'start' | 'end'> & { readonly service: number };
const positive = (x: number) => Number.isSafeInteger(x) && x > 0;
const label = (x: string) =>
  typeof x === 'string' && x.length > 0 && x.length <= 128 && x.trim() === x;
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
function prepare(r: PeriodicDecoderRequest) {
  if (
    !label(r.contextId) ||
    !label(r.tickUnit) ||
    r.contexts.length < 1 ||
    r.contexts.length > 64 ||
    !positive(r.maxHyperperiodTicks) ||
    r.maxHyperperiodTicks > 10_000_000 ||
    !positive(r.maxJobs) ||
    r.maxJobs > 100_000
  )
    throw new RangeError('Invalid periodic decoder bounds');
  const ids = new Set<string>();
  let H = 1n;
  for (const c of r.contexts) {
    if (
      !label(c.id) ||
      ids.has(c.id) ||
      !positive(c.periodTicks) ||
      !positive(c.serviceTicks) ||
      !positive(c.deadlineTicks) ||
      c.deadlineTicks > c.periodTicks ||
      c.serviceTicks > c.periodTicks ||
      !Number.isSafeInteger(c.phaseTicks) ||
      c.phaseTicks < 0 ||
      c.phaseTicks >= c.periodTicks
    )
      throw new RangeError('Invalid periodic decoder context');
    ids.add(c.id);
    const t = BigInt(c.periodTicks);
    H = (H / gcd(H, t)) * t;
  }
  if (H > BigInt(r.maxHyperperiodTicks)) return null;
  const jobs = r.contexts.reduce((sum, c) => sum + H / BigInt(c.periodTicks), 0n);
  if (jobs > BigInt(r.maxJobs)) return null;
  const horizon = Number(H);
  const queue: Job[] = [];
  for (const c of r.contexts) {
    for (let seq = 0; seq < horizon / c.periodTicks; seq++) {
      const release = c.phaseTicks + seq * c.periodTicks,
        deadline = release + c.deadlineTicks;
      queue.push({ contextId: c.id, sequence: seq, release, deadline, service: c.serviceTicks });
    }
  }
  const order = (a: Job, b: Job) =>
    a.deadline - b.deadline || a.contextId.localeCompare(b.contextId) || a.sequence - b.sequence;
  queue.sort((a, b) => a.release - b.release || order(a, b));
  return {
    horizon,
    queue,
    order,
    digest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
  };
}
/** Replay independent of the EDF choice: check identity, releases,
 * nonoverlap, exact service completion, deadlines and empty boundary. */
export function verifyPeriodicDecoderCycle(
  r: PeriodicDecoderRequest,
  records: readonly PeriodicDecoderRecord[],
) {
  const x = prepare(r);
  if (!x) return false;
  if (records.length !== x.queue.length) return false;
  const expected = new Map(x.queue.map((j) => [j.contextId + ':' + j.sequence, j]));
  let previous = 0;
  for (const v of records) {
    const key = v.contextId + ':' + v.sequence,
      j = expected.get(key);
    if (!j) return false;
    if (
      v.release !== j.release ||
      v.deadline !== j.deadline ||
      !Number.isSafeInteger(v.start) ||
      !Number.isSafeInteger(v.end) ||
      v.start < j.release ||
      v.start < previous ||
      v.end - v.start !== j.service ||
      v.end > j.deadline ||
      v.end > x.horizon
    )
      return false;
    expected.delete(key);
    previous = v.end;
  }
  return expected.size === 0;
}
export function certifyPeriodicDecoderEdf(r: PeriodicDecoderRequest) {
  const x = prepare(r);
  if (!x)
    return {
      status: 'budget-exhausted' as const,
      hyperperiod: null,
      records: [] as PeriodicDecoderRecord[],
      scope: 'declared-periodic-serial-policy-not-hardware-admission' as const,
    };
  const records: PeriodicDecoderRecord[] = [];
  const ready: Job[] = [];
  let i = 0,
    time = 0;
  const common = {
    hyperperiod: x.horizon,
    contextDigest: x.digest,
    scope: 'declared-periodic-serial-policy-not-hardware-admission' as const,
  };
  while (i < x.queue.length || ready.length) {
    if (!ready.length && i < x.queue.length) time = Math.max(time, x.queue[i]!.release);
    while (i < x.queue.length && x.queue[i]!.release <= time) {
      ready.push(x.queue[i]!);
      i++;
    }
    ready.sort(x.order);
    const j = ready.shift()!;
    const end = time + j.service;
    const rec = {
      contextId: j.contextId,
      sequence: j.sequence,
      release: j.release,
      deadline: j.deadline,
      start: time,
      end,
    };
    records.push(rec);
    if (end > j.deadline)
      return { ...common, status: 'edf-deadline-missed' as const, records, missed: rec };
    if (end > x.horizon) return { ...common, status: 'unclosed-cycle' as const, records };
    time = end;
  }
  if (!verifyPeriodicDecoderCycle(r, records))
    throw new Error('Periodic decoder cycle replay failed');
  return { ...common, status: 'repeatable-cycle' as const, records, slack: x.horizon - time };
}

/** Bounded exact search for a closed nonpreemptive hyperperiod, allowing
 * voluntary idle to wait for a future release. For a fixed order, earliest
 * possible execution is dominating. No proof is produced on node exhaustion. */
export function searchExactPeriodicDecoderCycle(r: PeriodicDecoderRequest, maxNodes: number) {
  if (!Number.isSafeInteger(maxNodes) || maxNodes < 0 || maxNodes > 1_000_000)
    throw new RangeError('Invalid exact decoder search node budget');
  const x = prepare(r);
  if (!x || x.queue.length > 20)
    return {
      status: 'budget-exhausted' as const,
      hyperperiod: x?.horizon ?? null,
      nodes: 0,
      records: [] as PeriodicDecoderRecord[],
      scope: 'exact-closed-cycle-not-sporadic-or-carryover' as const,
    };
  const { horizon, queue, order } = x;
  const jobs = [...queue].sort(order);
  const all = (1 << jobs.length) - 1;
  const path: PeriodicDecoderRecord[] = [];
  const memo = new Map<number, number>();
  let nodes = 0;
  function visit(
    mask: number,
    time: number,
  ): 'feasible' | 'infeasible-closed-cycle' | 'budget-exhausted' {
    if (mask === 0) return 'feasible';
    if (nodes === maxNodes) return 'budget-exhausted';
    nodes++;
    const best = memo.get(mask);
    if (best !== undefined && best <= time) return 'infeasible-closed-cycle';
    memo.set(mask, time);
    // At the current time, any remaining job that cannot fit even if
    // placed next proves this branch impossible.
    for (const [i, j] of jobs.entries())
      if (mask & (1 << i)) {
        if (Math.max(time, j.release) + j.service > Math.min(j.deadline, horizon))
          return 'infeasible-closed-cycle';
      }
    for (const [i, j] of jobs.entries()) {
      if (!(mask & (1 << i))) continue;
      const start = Math.max(time, j.release),
        end = start + j.service;
      path.push({
        contextId: j.contextId,
        sequence: j.sequence,
        release: j.release,
        deadline: j.deadline,
        start,
        end,
      });
      const result = visit(mask ^ (1 << i), end);
      if (result === 'feasible') return result;
      path.pop();
      if (result === 'budget-exhausted') return result;
    }
    return 'infeasible-closed-cycle';
  }
  const status = visit(all, 0);
  if (status === 'feasible' && !verifyPeriodicDecoderCycle(r, path))
    throw new Error('Exact periodic decoder cycle replay failed');
  return {
    status,
    hyperperiod: horizon,
    nodes,
    records: status === 'feasible' ? path : [],
    contextDigest: x.digest,
    scope: 'exact-closed-cycle-not-sporadic-or-carryover' as const,
  };
}
