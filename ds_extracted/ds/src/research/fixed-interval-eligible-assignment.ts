import { createHash } from 'node:crypto';
export interface FixedIntervalEligibleAssignmentRequest {
  readonly resources: readonly string[];
  readonly tasks: ReadonlyArray<{
    readonly id: string;
    readonly start: number;
    readonly end: number;
    readonly eligible: ReadonlyArray<{ readonly resource: string; readonly value: number }>;
  }>;
  /** Optional global simultaneous task cap over the heterogeneous resource pool. */
  readonly maxConcurrent?: number;
  readonly maxStates: number;
  readonly maxTransitions: number;
}
/** Exact bounded chronological DP for fixed intervals and heterogeneous
 * unary resource eligibility/value. Equal next-available resource clocks
 * retain only the best exact objective; old completed clocks coalesce. */
export function optimizeFixedIntervalEligibleAssignment(
  input: FixedIntervalEligibleAssignmentRequest,
) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  const concurrent = r.maxConcurrent ?? r.resources.length;
  const label = (v: unknown): v is string =>
    typeof v === 'string' && v.trim().length > 0 && v.length <= 256;
  if (
    !safe(r.resources.length, 1, 16) ||
    new Set(r.resources).size !== r.resources.length ||
    r.resources.some((x) => !label(x)) ||
    !safe(r.tasks.length, 1, 128) ||
    !safe(concurrent, 0, r.resources.length) ||
    !safe(r.maxStates, 1, 200000) ||
    !safe(r.maxTransitions, 1, 2000000)
  )
    throw new RangeError('Invalid bounded heterogeneous fixed interval assignment');
  const resourceIndex = new Map(r.resources.map((x, i) => [x, i])),
    ids = new Set<string>();
  const tasks = r.tasks
    .map((t) => {
      if (
        !label(t.id) ||
        ids.has(t.id) ||
        !Number.isSafeInteger(t.start) ||
        t.start < 0 ||
        !Number.isSafeInteger(t.end) ||
        t.end <= t.start ||
        t.eligible.length > r.resources.length
      )
        throw new RangeError('Invalid or duplicate eligible interval task');
      ids.add(t.id);
      const seen = new Set<string>();
      const eligible = t.eligible.map((e) => {
        if (
          !resourceIndex.has(e.resource) ||
          seen.has(e.resource) ||
          !Number.isSafeInteger(e.value)
        )
          throw new RangeError('Invalid interval resource eligibility/value');
        seen.add(e.resource);
        return { resource: resourceIndex.get(e.resource)!, value: BigInt(e.value) };
      });
      return { ...t, eligible };
    })
    .sort((a, b) => a.start - b.start || a.end - b.end || (a.id < b.id ? -1 : 1));
  const scope =
    'exact-bounded-chronological-heterogeneous-unary-fixed-interval-assignment-not-quantum-speedup' as const;
  type Assignment = { taskId: string; resource: string; start: number; end: number; value: string };
  type State = { available: number[]; objective: bigint; assignments: Assignment[] };
  const init = Array<number>(r.resources.length).fill(0),
    key = (a: readonly number[]) => a.join(',');
  let frontier = new Map<string, State>([
      [key(init), { available: init, objective: 0n, assignments: [] }],
    ]),
    states = 1,
    transitions = 0,
    peakStates = 1;
  for (const [i, t] of tasks.entries()) {
    const nextStart = tasks[i + 1]?.start ?? Number.MAX_SAFE_INTEGER,
      next = new Map<string, State>();
    function admit(s: State, resource: number | null, value: bigint) {
      if (transitions === r.maxTransitions) return false;
      transitions++;
      const available = s.available.map((x) => (x <= nextStart ? 0 : x));
      if (resource !== null) available[resource] = t.end <= nextStart ? 0 : t.end;
      const objective = s.objective + value,
        id = key(available),
        old = next.get(id);
      if (!old || objective > old.objective) {
        if (!old) {
          if (states === r.maxStates) return false;
          states++;
        }
        next.set(id, {
          available,
          objective,
          assignments:
            resource === null
              ? s.assignments
              : [
                  ...s.assignments,
                  {
                    taskId: t.id,
                    resource: r.resources[resource]!,
                    start: t.start,
                    end: t.end,
                    value: value.toString(),
                  },
                ],
        });
      }
      return true;
    }
    for (const s of frontier.values()) {
      if (!admit(s, null, 0n))
        return { status: 'search-budget-exhausted' as const, scope, certificate: null };
      if (s.available.filter((x) => x > t.start).length >= concurrent) continue;
      for (const e of t.eligible)
        if (s.available[e.resource]! <= t.start)
          if (!admit(s, e.resource, e.value))
            return { status: 'search-budget-exhausted' as const, scope, certificate: null };
    }
    frontier = next;
    peakStates = Math.max(peakStates, frontier.size);
  }
  let best: State | undefined;
  for (const s of frontier.values()) if (!best || s.objective > best.objective) best = s;
  if (!best) throw new Error('Exact fixed interval assignment frontier empty');
  const original = new Map(r.tasks.map((t) => [t.id, t])),
    used = new Set<string>(),
    available = Array<number>(r.resources.length).fill(0);
  let objective = 0n;
  for (const a of best.assignments) {
    const t = original.get(a.taskId),
      i = resourceIndex.get(a.resource),
      value = t?.eligible.find((x) => x.resource === a.resource)?.value;
    if (
      !t ||
      i === undefined ||
      value === undefined ||
      used.has(a.taskId) ||
      a.start !== t.start ||
      a.end !== t.end ||
      available[i]! > a.start ||
      BigInt(value) !== BigInt(a.value)
    )
      throw new Error('Exact eligible interval assignment witness mismatch');
    used.add(a.taskId);
    available[i] = a.end;
    objective += BigInt(value);
  }
  // Independently replay global half-open interval capacity at every event.
  const events = new Map<number, number>();
  for (const a of best.assignments) {
    events.set(a.start, (events.get(a.start) ?? 0) + 1);
    events.set(a.end, (events.get(a.end) ?? 0) - 1);
  }
  let active = 0,
    peakConcurrent = 0;
  for (const tick of [...events.keys()].sort((a, b) => a - b)) {
    active += events.get(tick)!;
    peakConcurrent = Math.max(peakConcurrent, active);
    if (active < 0 || active > concurrent)
      throw new Error('Exact global interval capacity replay mismatch');
  }
  if (active !== 0) throw new Error('Exact global interval event conservation mismatch');
  if (objective !== best.objective)
    throw new Error('Exact eligible interval objective replay mismatch');
  return {
    status: 'certified-optimal' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(
          JSON.stringify(
            concurrent === r.resources.length
              ? [r.resources, r.tasks]
              : [r.resources, r.tasks, concurrent],
          ),
        )
        .digest('hex'),
      objectiveValue: objective.toString(),
      maxConcurrent: concurrent,
      peakConcurrent,
      assignments: best.assignments,
      states,
      peakStates,
      transitions,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
