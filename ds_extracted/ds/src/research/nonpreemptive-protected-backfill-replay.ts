import { createHash } from 'node:crypto';
import type {
  NonpreemptiveProtectedBackfillRequest,
  ProtectedBackfillDemand,
  ProtectedBackfillInterval,
  planNonpreemptiveProtectedBackfill,
} from './nonpreemptive-protected-backfill.js';
export type NonpreemptiveProtectedBackfillReport = ReturnType<
  typeof planNonpreemptiveProtectedBackfill
>;
/** Independent direct half-open endpoint-segment resource census, first
 * re-establishing the earliest reservation, then replaying original-order
 * conservative backfill admissions and unknown release refusals. */
export function verifyNonpreemptiveProtectedBackfill(
  input: NonpreemptiveProtectedBackfillRequest,
  claimed: NonpreemptiveProtectedBackfillReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const id = (x: string) => typeof x === 'string' && x.trim().length > 0,
      tick = (x: number) => Number.isSafeInteger(x) && x >= 0,
      positive = (x: number) => tick(x) && x > 0;
    if (
      !tick(r.nowTick) ||
      !positive(r.maxFeasibilityChecks) ||
      r.maxFeasibilityChecks > 10000 ||
      r.resources.length < 1 ||
      r.resources.length > 64 ||
      r.existing.length + (r.persistentExisting?.length ?? 0) > 512 ||
      r.backfill.length > 128 ||
      new Set(r.resources.map((x) => x.id)).size !== r.resources.length ||
      r.resources.some((x) => !id(x.id) || !positive(x.capacity))
    )
      return mismatch('Invalid original protected backfill resource model');
    const allIds = [
      ...r.existing.map((x) => x.id),
      ...(r.persistentExisting ?? []).map((x) => x.id),
      r.protectedJob.id,
      ...r.backfill.map((x) => x.id),
    ];
    if (new Set(allIds).size !== allIds.length || !allIds.every(id))
      return mismatch('Original reservation identities differ');
    const demand = (d: readonly ProtectedBackfillDemand[]) =>
      d.length <= r.resources.length &&
      new Set(d.map((x) => x.resourceId)).size === d.length &&
      d.every((x) => positive(x.units) && r.resources.some((y) => y.id === x.resourceId));
    if (
      r.existing.some(
        (x) =>
          !tick(x.startTick) || !tick(x.endTick) || x.startTick >= x.endTick || !demand(x.demand),
      )
    )
      return mismatch('Invalid original existing intervals');
    if ((r.persistentExisting ?? []).some((x) => !tick(x.startTick) || !demand(x.demand)))
      return mismatch('Original persistent commitment bounds differ');
    const h = r.protectedJob;
    if (
      !tick(h.releaseTick) ||
      !positive(h.durationTicks) ||
      !tick(h.deadlineTick) ||
      !demand(h.demand) ||
      r.backfill.some(
        (x) =>
          !tick(x.releaseTick) ||
          (x.durationTicks !== null && !positive(x.durationTicks)) ||
          (x.cleanupTicks !== null && !tick(x.cleanupTicks)) ||
          !demand(x.demand) ||
          (x.cleanupDemand !== undefined && !demand(x.cleanupDemand)),
      )
    )
      return mismatch('Invalid original job bounds or demand');
    let checks = 0;
    const feasible = (intervals: readonly ProtectedBackfillInterval[]) => {
      if (++checks > r.maxFeasibilityChecks) throw new Error('Original feasibility cap exceeded');
      const ticks = [...new Set(intervals.flatMap((x) => [x.startTick, x.endTick]))].sort(
        (a, b) => a - b,
      );
      for (const t of ticks)
        for (const resource of r.resources) {
          let load = 0n;
          for (const x of intervals)
            if (x.startTick <= t && t < x.endTick)
              for (const d of x.demand) if (d.resourceId === resource.id) load += BigInt(d.units);
          if (load > BigInt(resource.capacity)) return false;
        }
      return true;
    };
    const plus = (a: number, b: number) => {
      const x = BigInt(a) + BigInt(b);
      if (x > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Original backfill tick overflow');
      return Number(x);
    };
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
    if (!feasible(existing)) return mismatch('Original existing capacity violation');
    const first = Math.max(r.nowTick, h.releaseTick),
      startSet = new Set<number>([first]);
    for (const x of r.existing) if (x.endTick >= first) startSet.add(x.endTick);
    let reserved: ProtectedBackfillInterval | null = null;
    for (const t of [...startSet].sort((a, b) => a - b)) {
      if (BigInt(t) + BigInt(h.durationTicks) > BigInt(h.deadlineTick)) break;
      const x = { id: h.id, startTick: t, endTick: plus(t, h.durationTicks), demand: h.demand };
      if (feasible([...existing, x])) {
        reserved = x;
        break;
      }
    }
    const committed: ProtectedBackfillInterval[] = [...existing, ...(reserved ? [reserved] : [])],
      rows = [];
    for (const x of r.backfill) {
      let rejection: string | null = null,
        endTick: number | null = null,
        cleanupEndTick: number | null = null;
      if (!reserved) rejection = 'protected-job-not-reservable';
      else if (x.releaseTick > r.nowTick) rejection = 'not-yet-released';
      else if (x.durationTicks === null || x.cleanupTicks === null)
        rejection = 'unknown-execution-or-cleanup-bound';
      else {
        endTick = plus(r.nowTick, x.durationTicks);
        cleanupEndTick = plus(endTick, x.cleanupTicks);
        const candidate: ProtectedBackfillInterval[] = [
          { id: x.id, startTick: r.nowTick, endTick, demand: x.demand },
        ];
        if (cleanupEndTick > endTick)
          candidate.push({
            id: x.id + ':cleanup',
            startTick: endTick,
            endTick: cleanupEndTick,
            demand: x.cleanupDemand ?? x.demand,
          });
        if (!feasible([...committed, ...candidate]))
          rejection = 'protected-or-existing-resource-conflict';
        else committed.push(...candidate);
      }
      rows.push({ id: x.id, admitted: rejection === null, rejection, endTick, cleanupEndTick });
    }
    const cert = {
      protectedReservation: reserved,
      rows,
      acceptedBackfillIds: rows.filter((x) => x.admitted).map((x) => x.id),
      feasibilityChecks: checks,
      hardwareExecuted: false,
      globalSchedulingOptimumProved: false,
    };
    const digest = createHash('sha256')
      .update(JSON.stringify([r, cert]))
      .digest('hex');
    if (
      !Object.is(p.status, 'planned-protected-nonpreemptive-backfill') ||
      !Object.is(p.scope, 'declared-nonpreemptive-protected-reservation-greedy-backfill') ||
      JSON.stringify(c) !== JSON.stringify({ ...cert, digest })
    )
      return mismatch(
        'Original protected reservation, backfill release/capacity, work or digest differs',
      );
    return {
      status: 'verified-protected-nonpreemptive-backfill' as const,
      certificate: {
        protectedReservation: reserved,
        acceptedBackfillIds: cert.acceptedBackfillIds,
        digest,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
