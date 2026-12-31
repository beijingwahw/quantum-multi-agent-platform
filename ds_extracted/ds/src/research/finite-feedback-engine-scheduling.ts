import { createHash } from 'node:crypto';
export interface FiniteFeedbackEngineSchedulingRequest {
  readonly engines: ReadonlyArray<{ readonly id: string; readonly availableTick: number }>;
  /** Original ordered task population, optional admission, no preemption. */
  readonly jobs: ReadonlyArray<{
    readonly id: string;
    readonly recordReadyTick: number;
    readonly worstCaseServiceTicks: number;
    readonly deadlineTick: number;
    readonly eligibleEngineIds: readonly string[];
  }>;
  /** Optional bound on the total number of admitted original jobs. */
  readonly maximumAdmittedJobs?: number;
  readonly maximumStates: number;
  readonly maximumTransitions: number;
}
type Slot = { engineIndex: number; start: bigint; end: bigint };
type State = {
  mask: number;
  free: bigint[];
  slots: Array<Slot | null>;
  sum: bigint;
  count: number;
};
const max = (a: bigint, b: bigint) => (a > b ? a : b);
/** Exact optional admission to declared independent nonpreemptive
 * feedback engines. Earliest-start schedules suffice for fixed per-engine
 * orders. Maximize count then original ordered admission, minimize makespan
 * and sum of completion ticks, then canonical original-index slots. */
export function optimizeFiniteFeedbackEngineScheduling(
  input: FiniteFeedbackEngineSchedulingRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-ordered-declared-nonpreemptive-feedback-engine-deadline-scheduling' as const,
    n = r.jobs.length,
    M = r.engines.length,
    cap = r.maximumAdmittedJobs ?? n,
    safe = (x: number, min: number, max = Number.MAX_SAFE_INTEGER) =>
      Number.isSafeInteger(x) && x >= min && x <= max,
    id = (x: string) => typeof x === 'string' && x.trim().length > 0,
    engineMap = new Map(r.engines.map((e, i) => [e.id, i]));
  if (
    !safe(n, 0, 12) ||
    !safe(M, 1, 4) ||
    !safe(cap, 0, 12) ||
    engineMap.size !== M ||
    new Set(r.jobs.map((j) => j.id)).size !== n ||
    r.engines.some((e) => !id(e.id) || !safe(e.availableTick, 0)) ||
    r.jobs.some(
      (j) =>
        !id(j.id) ||
        !safe(j.recordReadyTick, 0) ||
        !safe(j.worstCaseServiceTicks, 1) ||
        !safe(j.deadlineTick, 0) ||
        !j.eligibleEngineIds.length ||
        new Set(j.eligibleEngineIds).size !== j.eligibleEngineIds.length ||
        j.eligibleEngineIds.some((e) => !engineMap.has(e)),
    ) ||
    !safe(r.maximumStates, 1, 1000000) ||
    !safe(r.maximumTransitions, 1, 10000000)
  )
    throw new RangeError('Invalid original finite feedback engine scheduling model');
  const elig = r.jobs.map((j) =>
      j.eligibleEngineIds.map((e) => engineMap.get(e)!).sort((a, b) => a - b),
    ),
    initial: State = {
      mask: 0,
      free: r.engines.map((e) => BigInt(e.availableTick)),
      slots: Array<Slot | null>(n).fill(null),
      sum: 0n,
      count: 0,
    },
    makespan = (s: State) => s.slots.reduce((m, v) => (v ? max(m, v.end) : m), 0n),
    slotCompare = (x: State, y: State) => {
      for (let i = 0; i < n; i++) {
        const a = x.slots[i],
          b = y.slots[i];
        if (!a || !b) continue;
        if (a.engineIndex !== b.engineIndex) return a.engineIndex - b.engineIndex;
        if (a.start !== b.start) return a.start < b.start ? -1 : 1;
      }
      return 0;
    },
    compare = (x: State, y: State) => {
      if (x.count !== y.count) return y.count - x.count;
      for (let i = 0; i < n; i++) {
        const a = x.slots[i] !== null,
          b = y.slots[i] !== null;
        if (a !== b) return a ? -1 : 1;
      }
      const a = makespan(x),
        b = makespan(y);
      if (a !== b) return a < b ? -1 : 1;
      if (x.sum !== y.sum) return x.sum < y.sum ? -1 : 1;
      return slotCompare(x, y);
    };
  let best = initial,
    frontier = [initial],
    states = 1,
    transitions = 0;
  for (let depth = 0; depth < Math.min(n, cap); depth++) {
    const next = new Map<string, State>();
    for (const s of frontier)
      for (let i = 0; i < n; i++) {
        if (s.mask & (1 << i)) continue;
        const job = r.jobs[i]!;
        for (const engineIndex of elig[i]!) {
          if (++transitions > r.maximumTransitions)
            return {
              status: 'feedback-engine-transition-work-withheld' as const,
              scope,
              certificate: null,
            };
          const start = max(s.free[engineIndex]!, BigInt(job.recordReadyTick)),
            end = start + BigInt(job.worstCaseServiceTicks);
          if (end > BigInt(job.deadlineTick)) continue;
          const v: State = {
            mask: s.mask | (1 << i),
            free: [...s.free],
            slots: [...s.slots],
            sum: s.sum + end,
            count: s.count + 1,
          };
          v.free[engineIndex] = end;
          v.slots[i] = { engineIndex, start, end };
          const key = v.mask + ':' + v.free.join(','),
            old = next.get(key);
          if (!old) {
            if (++states > r.maximumStates)
              return {
                status: 'feedback-engine-state-work-withheld' as const,
                scope,
                certificate: null,
              };
            next.set(key, v);
          } else if (v.sum < old.sum || (v.sum === old.sum && slotCompare(v, old) < 0))
            next.set(key, v);
        }
      }
    frontier = [...next.values()];
    for (const s of frontier) if (compare(s, best) < 0) best = s;
    if (!frontier.length) break;
  }
  const selected = best.slots.flatMap((slot, i) =>
      slot
        ? [
            {
              jobId: r.jobs[i]!.id,
              engineId: r.engines[slot.engineIndex]!.id,
              startTick: String(slot.start),
              completeTick: String(slot.end),
            },
          ]
        : [],
    ),
    certificate = {
      selected,
      admissionVector: best.slots.map((x) => x !== null),
      admittedCount: best.count,
      makespanTick: String(makespan(best)),
      sumCompletionTicks: String(best.sum),
      statesExamined: states,
      transitionsExamined: transitions,
      optimalWithinDeclaredNonpreemptiveEngineModelEstablished: true as const,
      actualPhysicalDecoderLatencyEstablished: false as const,
      hardwareExecuted: false as const,
    };
  return {
    status: 'optimized-finite-declared-feedback-engine-schedule' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
