import { createHash } from 'node:crypto';
export interface ProtectedBackfillDemand {
  readonly resourceId: string;
  readonly units: number;
}
export interface ProtectedBackfillInterval {
  readonly id: string;
  readonly startTick: number;
  readonly endTick: number;
  readonly demand: readonly ProtectedBackfillDemand[];
}
export interface NonpreemptiveProtectedBackfillRequest {
  readonly nowTick: number;
  readonly resources: ReadonlyArray<{ readonly id: string; readonly capacity: number }>;
  /** Known original latest complete release intervals. */
  readonly existing: readonly ProtectedBackfillInterval[];
  /** Original occupied commitments without a finite certified release. */
  readonly persistentExisting?: ReadonlyArray<{
    readonly id: string;
    readonly startTick: number;
    readonly demand: readonly ProtectedBackfillDemand[];
  }>;
  readonly protectedJob: {
    readonly id: string;
    readonly releaseTick: number;
    readonly durationTicks: number;
    readonly deadlineTick: number;
    readonly demand: readonly ProtectedBackfillDemand[];
  };
  readonly backfill: ReadonlyArray<{
    readonly id: string;
    readonly releaseTick: number;
    readonly durationTicks: number | null;
    readonly cleanupTicks: number | null;
    readonly demand: readonly ProtectedBackfillDemand[];
    readonly cleanupDemand?: readonly ProtectedBackfillDemand[];
  }>;
  readonly maxFeasibilityChecks: number;
}
const id = (x: string) => typeof x === 'string' && x.trim().length > 0;
const tick = (x: number) => Number.isSafeInteger(x) && x >= 0;
const positive = (x: number) => tick(x) && x > 0;
/** Reserve earliest known feasible high-priority job first, then greedily
 * admit caller-ordered nonpreemptive backfills starting now only if their
 * entire declared execution and cleanup cannot delay that reservation.
 * Unknown release bounds never become a promise. */
export function planNonpreemptiveProtectedBackfill(input: NonpreemptiveProtectedBackfillRequest) {
  const r = structuredClone(input),
    scope = 'declared-nonpreemptive-protected-reservation-greedy-backfill' as const;
  if (
    !tick(r.nowTick) ||
    !positive(r.maxFeasibilityChecks) ||
    r.maxFeasibilityChecks > 10000 ||
    r.resources.length < 1 ||
    r.resources.length > 64 ||
    r.existing.length + (r.persistentExisting?.length ?? 0) > 512 ||
    r.backfill.length > 128
  )
    throw new RangeError('Invalid bounded protected backfill model');
  const caps = new Map<string, bigint>(),
    ids = new Set<string>();
  for (const resource of r.resources) {
    if (!id(resource.id) || caps.has(resource.id) || !positive(resource.capacity))
      throw new RangeError('Invalid declared resource identity/capacity');
    caps.set(resource.id, BigInt(resource.capacity));
  }
  const demand = (d: readonly ProtectedBackfillDemand[]) => {
    if (
      d.length > caps.size ||
      new Set(d.map((x) => x.resourceId)).size !== d.length ||
      d.some((x) => !caps.has(x.resourceId) || !positive(x.units))
    )
      throw new RangeError('Invalid declared backfill demand');
  };
  const checkId = (x: string) => {
    if (!id(x) || ids.has(x)) throw new RangeError('Duplicate or invalid reservation identity');
    ids.add(x);
  };
  for (const x of r.existing) {
    checkId(x.id);
    demand(x.demand);
    if (!tick(x.startTick) || !tick(x.endTick) || x.endTick <= x.startTick)
      throw new RangeError('Invalid original reservation interval');
  }
  for (const x of r.persistentExisting ?? []) {
    checkId(x.id);
    demand(x.demand);
    if (!tick(x.startTick)) throw new RangeError('Invalid original persistent commitment start');
  }
  const h = r.protectedJob;
  checkId(h.id);
  demand(h.demand);
  if (!tick(h.releaseTick) || !positive(h.durationTicks) || !tick(h.deadlineTick))
    throw new RangeError('Invalid protected job timing');
  for (const x of r.backfill) {
    checkId(x.id);
    demand(x.demand);
    if (x.cleanupDemand !== undefined) demand(x.cleanupDemand);
    if (
      !tick(x.releaseTick) ||
      (x.durationTicks !== null && !positive(x.durationTicks)) ||
      (x.cleanupTicks !== null && !tick(x.cleanupTicks))
    )
      throw new RangeError('Invalid backfill timing bound');
  }
  let checks = 0;
  const budget = 'Protected backfill feasibility budget exhausted';
  const feasible = (intervals: readonly ProtectedBackfillInterval[]) => {
    if (++checks > r.maxFeasibilityChecks) throw new Error(budget);
    const events = new Map<number, Map<string, bigint>>();
    const add = (t: number, d: readonly ProtectedBackfillDemand[], sign: bigint) => {
      const bucket = events.get(t) ?? new Map<string, bigint>();
      for (const x of d)
        bucket.set(x.resourceId, (bucket.get(x.resourceId) ?? 0n) + BigInt(x.units) * sign);
      events.set(t, bucket);
    };
    for (const x of intervals) {
      add(x.startTick, x.demand, 1n);
      add(x.endTick, x.demand, -1n);
    }
    const load = new Map<string, bigint>();
    for (const t of [...events.keys()].sort((a, b) => a - b))
      for (const [resource, delta] of events.get(t)!) {
        const value = (load.get(resource) ?? 0n) + delta;
        if (value < 0n || value > caps.get(resource)!) return false;
        load.set(resource, value);
      }
    return [...load.values()].every((v) => v === 0n);
  };
  const plus = (a: number, b: number) => {
    const s = BigInt(a) + BigInt(b);
    if (s > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('Backfill tick overflow');
    return Number(s);
  };
  // Unknown release is conservatively occupied throughout every finite
  // horizon relevant to this request, not replaced by an estimated end.
  const horizon = Math.max(
    r.nowTick,
    h.deadlineTick,
    ...r.existing.map((x) => x.endTick),
    ...r.backfill.flatMap((x) =>
      x.durationTicks === null || x.cleanupTicks === null
        ? []
        : [plus(plus(r.nowTick, x.durationTicks), x.cleanupTicks)],
    ),
  );
  const existing = [
    ...r.existing,
    ...(r.persistentExisting ?? []).flatMap((x) =>
      x.startTick < horizon ? [{ ...x, endTick: horizon }] : [],
    ),
  ];
  try {
    if (!feasible(existing))
      throw new RangeError('Original existing reservation capacity violated');
    const earliest = Math.max(r.nowTick, h.releaseTick),
      starts = [
        ...new Set([
          earliest,
          ...r.existing.flatMap((x) => (x.endTick >= earliest ? [x.endTick] : [])),
        ]),
      ].sort((a, b) => a - b);
    let protectedReservation: ProtectedBackfillInterval | null = null;
    for (const startTick of starts) {
      if (BigInt(startTick) + BigInt(h.durationTicks) > BigInt(h.deadlineTick)) break;
      const interval = {
        id: h.id,
        startTick,
        endTick: plus(startTick, h.durationTicks),
        demand: h.demand,
      };
      if (feasible([...existing, interval])) {
        protectedReservation = interval;
        break;
      }
    }
    const committed: ProtectedBackfillInterval[] = [
      ...existing,
      ...(protectedReservation ? [protectedReservation] : []),
    ];
    const rows = [];
    for (const x of r.backfill) {
      let rejection: string | null = null,
        endTick: number | null = null,
        cleanupEndTick: number | null = null;
      if (!protectedReservation) rejection = 'protected-job-not-reservable';
      else if (x.releaseTick > r.nowTick) rejection = 'not-yet-released';
      else if (x.durationTicks === null || x.cleanupTicks === null)
        rejection = 'unknown-execution-or-cleanup-bound';
      else {
        endTick = plus(r.nowTick, x.durationTicks);
        cleanupEndTick = plus(endTick, x.cleanupTicks);
        const intervals: ProtectedBackfillInterval[] = [
          { id: x.id, startTick: r.nowTick, endTick, demand: x.demand },
        ];
        if (cleanupEndTick > endTick)
          intervals.push({
            id: x.id + ':cleanup',
            startTick: endTick,
            endTick: cleanupEndTick,
            demand: x.cleanupDemand ?? x.demand,
          });
        if (feasible([...committed, ...intervals])) committed.push(...intervals);
        else rejection = 'protected-or-existing-resource-conflict';
      }
      rows.push({ id: x.id, admitted: rejection === null, rejection, endTick, cleanupEndTick });
    }
    const certificate = {
      protectedReservation,
      rows,
      acceptedBackfillIds: rows.filter((x) => x.admitted).map((x) => x.id),
      feasibilityChecks: checks,
      hardwareExecuted: false as const,
      globalSchedulingOptimumProved: false as const,
    };
    return {
      status: 'planned-protected-nonpreemptive-backfill' as const,
      scope,
      certificate: {
        ...certificate,
        digest: createHash('sha256')
          .update(JSON.stringify([r, certificate]))
          .digest('hex'),
      },
    };
  } catch (error) {
    if (error instanceof Error && error.message === budget)
      return { status: 'protected-backfill-work-withheld' as const, scope, certificate: null };
    throw error;
  }
}
