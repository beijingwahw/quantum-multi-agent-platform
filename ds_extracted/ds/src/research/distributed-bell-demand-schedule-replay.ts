import type {
  DistributedBellDemandScheduleRequest,
  scheduleDistributedBellDemand,
} from './distributed-bell-demand-schedule.js';
export type DistributedBellDemandScheduleReport = ReturnType<typeof scheduleDistributedBellDemand>;
/** Independently reconstruct dependency completion, per-channel FIFO
 * acquisition and earliest eligible declared supply window. Verify the
 * complete event-work census, without invoking the scheduler. */
export function verifyDistributedBellDemandSchedule(
  input: DistributedBellDemandScheduleRequest,
  claimed: DistributedBellDemandScheduleReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    validId = (x: string) => typeof x === 'string' && x.length > 0 && x.length <= 128;
  if (
    !safe(r.gates.length, 1, 1000) ||
    !safe(r.supply.length, 0, 10000) ||
    !safe(r.horizonTicks, 1, 1000000000) ||
    !safe(r.maximumWork, 1, 10000000)
  )
    throw new RangeError('Invalid bounded distributed Bell replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    N = r.gates.length,
    P = r.supply.length;
  if (c.timings.length !== N) return mismatch('incomplete gate timing table');
  const ids = new Set<string>(),
    pairIds = new Set<string>(),
    last = new Map<string, number>(),
    channels = new Map<string, number[]>();
  for (const [i, g] of r.gates.entries()) {
    if (
      !validId(g.id) ||
      ids.has(g.id) ||
      !safe(g.durationTicks, 1, r.horizonTicks) ||
      g.dataQubits.length < 1 ||
      g.dataQubits.length > 16 ||
      new Set(g.dataQubits).size !== g.dataQubits.length ||
      g.dataQubits.some((q) => !validId(q)) ||
      (g.communicationQubit !== null &&
        (!validId(g.communicationQubit) || g.dataQubits.length !== 2))
    )
      throw new RangeError('Invalid distributed gate');
    ids.add(g.id);
    const t = c.timings[i]!,
      preds = g.dataQubits.flatMap((q) => {
        const j = last.get(q);
        return j === undefined ? [] : [j];
      }),
      ready = preds.reduce((a, j) => Math.max(a, c.timings[j]!.completeAt), 0);
    if (
      t.gateId !== g.id ||
      t.readyAt !== ready ||
      !safe(t.startAt, ready, r.horizonTicks) ||
      t.completeAt !== t.startAt + g.durationTicks ||
      t.completeAt > r.horizonTicks
    )
      return mismatch('gate identity, readiness or duration differs');
    if (g.communicationQubit === null) {
      if (t.startAt !== ready || t.communicationAcquiredAt !== null || t.pairId !== null)
        return mismatch('local gate not started at dependency readiness');
    } else {
      const a = channels.get(g.communicationQubit) ?? [];
      a.push(i);
      channels.set(g.communicationQubit, a);
      if (
        t.communicationAcquiredAt === null ||
        !safe(t.communicationAcquiredAt, ready, t.startAt) ||
        t.pairId === null
      )
        return mismatch('missing remote acquisition or pair');
    }
    for (const q of g.dataQubits) last.set(q, i);
  }
  if ([...channels.keys()].some((q) => last.has(q)))
    throw new RangeError('Communication and data resource IDs overlap');
  for (const pair of r.supply) {
    if (
      !validId(pair.id) ||
      pairIds.has(pair.id) ||
      !channels.has(pair.communicationQubit) ||
      !safe(pair.availableAt, 0, r.horizonTicks) ||
      !safe(pair.expiresAt, pair.availableAt + 1, 1000000001)
    )
      throw new RangeError('Invalid declared Bell supply window');
    pairIds.add(pair.id);
  }
  let queueWait = 0,
    entanglementWait = 0;
  for (const [channel, indices] of channels) {
    indices.sort((a, b) => c.timings[a]!.readyAt - c.timings[b]!.readyAt || a - b);
    const used = new Set<string>();
    let available = 0;
    for (const i of indices) {
      const t = c.timings[i]!,
        acquired = Math.max(t.readyAt, available);
      if (t.communicationAcquiredAt !== acquired)
        return mismatch('FIFO acquisition or exclusive occupancy differs');
      let selected: string | null = null,
        earliest = Infinity;
      for (const pair of r.supply) {
        if (pair.communicationQubit !== channel || used.has(pair.id)) continue;
        const at = Math.max(acquired, pair.availableAt);
        if (at < pair.expiresAt && at < earliest) {
          earliest = at;
          selected = pair.id;
        }
      }
      if (selected === null || selected !== t.pairId || earliest !== t.startAt)
        return mismatch('earliest eligible single-use supply differs');
      used.add(selected);
      available = t.completeAt;
      queueWait += acquired - t.readyAt;
      entanglementWait += t.startAt - acquired;
    }
  }
  const makespan = Math.max(...c.timings.map((t) => t.completeAt)),
    events = new Set([
      0,
      ...c.timings.map((t) => t.completeAt),
      ...r.supply.filter((p) => p.availableAt <= makespan).map((p) => p.availableAt),
    ]);
  let work = 0;
  for (const tick of [...events].sort((a, b) => a - b)) {
    const before = c.timings.filter(
        (t) =>
          t.communicationAcquiredAt !== null &&
          t.communicationAcquiredAt < tick &&
          t.completeAt >= tick,
      ).length,
      scanning =
        tick === makespan
          ? 0
          : c.timings.filter(
              (t) =>
                t.communicationAcquiredAt !== null &&
                t.communicationAcquiredAt <= tick &&
                tick <= t.startAt,
            ).length;
    work += N + P + before + scanning * P;
  }
  if (work > r.maximumWork) return mismatch('complete finite event work cap exceeded');
  const usedPairIds = c.timings.flatMap((t) => (t.pairId === null ? [] : [t.pairId]));
  if (
    !Object.is(p.status, 'certified-distributed-Bell-demand-timing') ||
    !Object.is(p.scope, 'dependency-driven-declared-Bell-supply-timing') ||
    JSON.stringify([
      c.makespanTicks,
      c.totalEntanglementWaitTicks,
      c.totalCommunicationQueueWaitTicks,
      c.usedPairIds,
      c.hardwareExecuted,
      c.physicalSupplyPredicted,
    ]) !== JSON.stringify([makespan, entanglementWait, queueWait, usedPairIds, false, false])
  )
    return mismatch('timing census or scope differs');
  return {
    status: 'verified-distributed-Bell-demand-timing' as const,
    certificate: {
      makespanTicks: makespan,
      totalEntanglementWaitTicks: entanglementWait,
      totalCommunicationQueueWaitTicks: queueWait,
      usedPairIds,
      hardwareExecuted: false as const,
    },
  };
}
