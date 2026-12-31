/** Dependency-driven remote CX demand ledger, inspired by
 * arXiv:2612.47008v1 Sec. III-C. Supply windows are declared traces,
 * not physical-network predictions. Gate order induces dependencies on
 * each participating data qubit; remote gates lock their assigned
 * communication qubit while waiting for an eligible Bell pair. */
export interface DistributedBellDemandGate {
  readonly id: string;
  readonly dataQubits: readonly string[];
  readonly durationTicks: number;
  readonly communicationQubit: string | null;
}
export interface DistributedBellSupplyWindow {
  readonly id: string;
  readonly communicationQubit: string;
  readonly availableAt: number;
  readonly expiresAt: number;
}
export interface DistributedBellDemandScheduleRequest {
  readonly gates: readonly DistributedBellDemandGate[];
  readonly supply: readonly DistributedBellSupplyWindow[];
  readonly horizonTicks: number;
  readonly maximumWork: number;
}
export interface DistributedBellDemandTiming {
  readonly gateId: string;
  readonly readyAt: number;
  readonly communicationAcquiredAt: number | null;
  readonly pairId: string | null;
  readonly startAt: number;
  readonly completeAt: number;
}
export function scheduleDistributedBellDemand(input: DistributedBellDemandScheduleRequest) {
  const r = structuredClone(input),
    scope = 'dependency-driven-declared-Bell-supply-timing' as const,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    validId = (x: string) => typeof x === 'string' && x.length > 0 && x.length <= 128;
  if (
    !safe(r.gates.length, 1, 1000) ||
    !safe(r.supply.length, 0, 10000) ||
    !safe(r.horizonTicks, 1, 1000000000) ||
    !safe(r.maximumWork, 1, 10000000)
  )
    throw new RangeError('Invalid bounded distributed Bell schedule');
  const ids = new Set<string>(),
    pairIds = new Set<string>(),
    last = new Map<string, number>(),
    channels = new Set<string>(),
    deps: number[][] = [];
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
    if (g.communicationQubit !== null) channels.add(g.communicationQubit);
    deps.push([
      ...new Set(
        g.dataQubits.flatMap((q) => {
          const old = last.get(q);
          return old === undefined ? [] : [old];
        }),
      ),
    ]);
    for (const q of g.dataQubits) last.set(q, i);
  }
  for (const p of r.supply) {
    if (
      !validId(p.id) ||
      pairIds.has(p.id) ||
      !channels.has(p.communicationQubit) ||
      !safe(p.availableAt, 0, r.horizonTicks) ||
      !safe(p.expiresAt, p.availableAt + 1, 1000000001)
    )
      throw new RangeError('Invalid declared Bell supply window');
    pairIds.add(p.id);
  }
  // A communication qubit is a separate resource from logical data IDs.
  if ([...channels].some((q) => last.has(q)))
    throw new RangeError('Communication and data resource IDs overlap');
  const N = r.gates.length,
    ready = Array<number | null>(N).fill(null),
    acquired = Array<number | null>(N).fill(null),
    timing = Array<DistributedBellDemandTiming | null>(N).fill(null),
    locked = new Map<string, number>(),
    used = new Set<string>(),
    completed = new Set<number>(),
    queue: number[] = [];
  let work = 0,
    tick = 0;
  function spend(n: number) {
    work += n;
    return work <= r.maximumWork;
  }
  while (tick <= r.horizonTicks) {
    if (!spend(N + r.supply.length + locked.size))
      return { status: 'distributed-Bell-work-cap-withheld' as const, scope, certificate: null };
    for (const [i, t] of timing.entries())
      if (t && t.completeAt <= tick && !completed.has(i)) {
        completed.add(i);
        const c = r.gates[i]!.communicationQubit;
        if (c !== null) locked.delete(c);
      }
    if (completed.size === N) {
      const rows = timing.map((t) => t!),
        remote = rows.filter((t) => t.pairId !== null);
      return {
        status: 'certified-distributed-Bell-demand-timing' as const,
        scope,
        certificate: {
          timings: rows,
          makespanTicks: tick,
          totalEntanglementWaitTicks: remote.reduce(
            (a, t) => a + t.startAt - t.communicationAcquiredAt!,
            0,
          ),
          totalCommunicationQueueWaitTicks: remote.reduce(
            (a, t) => a + t.communicationAcquiredAt! - t.readyAt,
            0,
          ),
          usedPairIds: remote.map((t) => t.pairId!),
          hardwareExecuted: false as const,
          physicalSupplyPredicted: false as const,
        },
      };
    }
    for (const [i, g] of r.gates.entries())
      if (ready[i] === null && deps[i]!.every((d) => completed.has(d))) {
        ready[i] = tick;
        if (g.communicationQubit === null) {
          if (tick + g.durationTicks <= r.horizonTicks)
            timing[i] = {
              gateId: g.id,
              readyAt: tick,
              communicationAcquiredAt: null,
              pairId: null,
              startAt: tick,
              completeAt: tick + g.durationTicks,
            };
        } else queue.push(i);
      }
    for (let j = 0; j < queue.length;) {
      const i = queue[j]!,
        c = r.gates[i]!.communicationQubit!;
      if (locked.has(c)) {
        j++;
        continue;
      }
      locked.set(c, i);
      acquired[i] = tick;
      queue.splice(j, 1);
    }
    for (const [c, i] of locked) {
      if (timing[i] !== null) continue;
      if (!spend(r.supply.length))
        return { status: 'distributed-Bell-work-cap-withheld' as const, scope, certificate: null };
      const pair = r.supply.find(
          (p) =>
            p.communicationQubit === c &&
            p.availableAt <= tick &&
            tick < p.expiresAt &&
            !used.has(p.id),
        ),
        g = r.gates[i]!;
      if (pair && tick + g.durationTicks <= r.horizonTicks) {
        used.add(pair.id);
        timing[i] = {
          gateId: g.id,
          readyAt: ready[i]!,
          communicationAcquiredAt: acquired[i]!,
          pairId: pair.id,
          startAt: tick,
          completeAt: tick + g.durationTicks,
        };
      }
    }
    let next = r.horizonTicks + 1;
    for (const t of timing) if (t && t.completeAt > tick) next = Math.min(next, t.completeAt);
    for (const p of r.supply)
      if (p.availableAt > tick && !used.has(p.id)) next = Math.min(next, p.availableAt);
    if (next <= tick) throw new Error('Distributed demand event ordering invariant');
    tick = next;
  }
  return {
    status: 'distributed-Bell-deadline-or-supply-withheld' as const,
    scope,
    certificate: null,
  };
}
