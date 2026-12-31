import { createHash } from 'node:crypto';
import { verifyPackedSpinRailReadout } from './packed-spin-rail-readout-replay.js';
import type {
  PackedSpinRailTimingRequest,
  PackedSpinRailTiming,
  optimizePackedSpinRailTiming,
} from './packed-spin-rail-timing.js';
export type PackedSpinRailTimingReport = ReturnType<typeof optimizePackedSpinRailTiming>;
/** Independent iterative bit-mask enumeration of legal stop partitions,
 * then reconstruct their entire timing ledger from original order maps.
 * Compare full finite optimum, not solely feasibility of selected stops. */
export function verifyPackedSpinRailTiming(
  input: PackedSpinRailTimingRequest,
  claimed: PackedSpinRailTimingReport,
  maxIndependentWork: number,
): {
  status: string;
  reason?: string;
  certificate: {
    timing: PackedSpinRailTiming;
    artifactDigest: string;
    hardwareExecuted: false;
  } | null;
} {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const placement = r.readout.placement,
      events = placement.interactions,
      safe = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi,
      basis = (x: string) => x === 'X' || x === 'Z';
    if (
      placement.conveyorRails.length !== 1 ||
      !safe(events.length, 1, 12) ||
      r.readout.conveyorRailId !== placement.conveyorRails[0]!.id ||
      !safe(r.shuttleTicksPerSite, 1, 1000000) ||
      !safe(r.gateTicks, 1, 1000000) ||
      !safe(r.measurementTicks, 1, 1000000) ||
      !safe(r.preparationTicks, 0, 1000000) ||
      !safe(r.basisChangeTicks, 0, 1000000) ||
      !safe(r.readoutBasisTicks, 0, 1000000) ||
      !safe(r.resetTicks, 0, 1000000) ||
      !safe(r.maximumCycleTicks, 1, 1000000000) ||
      !safe(r.maximumAncillaLifetimeTicks, 1, 1000000000) ||
      !safe(r.maximumSearchNodes, 1, 1000000) ||
      !safe(r.maximumSearchWork, 1, 100000000) ||
      !safe(r.maximumIndependentReadoutWork, 1, 100000000) ||
      !safe(maxIndependentWork, 1, 100000000)
    )
      return mismatch('Original fixed single-conveyor timing model invalid');
    const checks = placement.conveyorRails[0]!.checkIds,
      checkMap = new Map(r.checkOrders.map((x) => [x.checkId, x])),
      dataMap = new Map(r.dataOrders.map((x) => [x.dataId, x]));
    if (
      r.checkOrders.length !== checks.length ||
      checkMap.size !== checks.length ||
      r.dataOrders.length !== placement.dataIds.length ||
      dataMap.size !== placement.dataIds.length
    )
      return mismatch('Original order coverage incomplete');
    const same = (list: readonly string[], expected: readonly string[]) =>
      list.length === expected.length &&
      new Set(list).size === list.length &&
      list.every((x) => expected.includes(x));
    for (const id of checks) {
      const x = checkMap.get(id);
      if (
        !x ||
        !basis(x.basis) ||
        !same(
          x.interactionIds,
          events.filter((e) => e.checkId === id).map((e) => e.id),
        )
      )
        return mismatch('Original check order incompatible');
    }
    for (const id of placement.dataIds) {
      const x = dataMap.get(id);
      if (
        !x ||
        !basis(x.initialBasis) ||
        !same(
          x.interactionIds,
          events.filter((e) => e.dataId === id).map((e) => e.id),
        )
      )
        return mismatch('Original data order incompatible');
    }
    const replay = verifyPackedSpinRailReadout(
      r.readout,
      c.readoutProof,
      r.maximumIndependentReadoutWork,
    );
    if (
      !replay.certificate ||
      !c.readoutProof.certificate ||
      JSON.stringify(replay) !== JSON.stringify(c.readoutReplay)
    )
      return mismatch('Original fixed readout plan proof differs');
    const readout = replay.certificate,
      placed = c.readoutProof.certificate.placementReplay.certificate;
    if (!placed) return mismatch('Original placement proof missing');
    const eventIndex = new Map(events.map((e, i) => [e.id, i])),
      offset = events.map(
        (e) => placed.placement.offsets.find((x) => x.interactionId === e.id)!.offset,
      ),
      bits = events.map((_, i) => 1 << i),
      full = (1 << events.length) - 1;
    const deps = events.map((e) => {
      const orders = [
        checkMap.get(e.checkId)!.interactionIds,
        dataMap.get(e.dataId)!.interactionIds,
      ];
      let mask = 0;
      for (const order of orders) {
        const at = order.indexOf(e.id);
        if (at > 0) mask |= bits[eventIndex.get(order[at - 1]!)!]!;
      }
      return mask;
    });
    const basisOf = events.map((e) => checkMap.get(e.checkId)!.basis),
      switches = events.map((e, i) => {
        const d = dataMap.get(e.dataId)!,
          j = d.interactionIds.indexOf(e.id);
        return (
          (j === 0 ? d.initialBasis : basisOf[eventIndex.get(d.interactionIds[j - 1]!)!]!) !==
          basisOf[i]!
        );
      });
    let work = 0,
      complete = 0,
      eligible = 0,
      producerNodes = 0,
      producerWork = 0;
    const spend = (n = 1) => {
      work += n;
      if (work > maxIndependentWork)
        throw new Error('independent-packed-spin-timing-work-withheld');
    };
    const stack: Array<{ done: number; stops: number[] }> = [{ done: 0, stops: [] }];
    let best: typeof c.timing | null = null;
    const indices = (mask: number) => events.flatMap((_, i) => (mask & bits[i]! ? [i] : []));
    const obj = (x: typeof c.timing) => [
      x.maximumLifetimeTicks,
      x.sumLifetimeTicks,
      x.cycleTicks,
      x.sumWaitTicks,
      x.maximumWaitTicks,
      x.largestOffset,
    ];
    const compare = (x: typeof c.timing, y: typeof c.timing) => {
      const a = obj(x),
        b = obj(y);
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
      const xa = JSON.stringify(x.gateStops.map((s) => s.interactionIds)),
        ya = JSON.stringify(y.gateStops.map((s) => s.interactionIds));
      return xa < ya ? -1 : xa > ya ? 1 : 0;
    };
    while (stack.length) {
      const state = stack.pop()!;
      spend(events.length);
      producerNodes++;
      producerWork += events.length;
      if (state.done !== full) {
        let ready = 0;
        for (let i = 0; i < events.length; i++)
          if (!(state.done & bits[i]!) && (state.done & deps[i]!) === deps[i]) ready |= bits[i]!;
        for (let sub = ready; sub; sub = (sub - 1) & ready) {
          spend();
          const group = indices(sub),
            p = offset[group[0]!]!;
          if (group.some((i) => offset[i] !== p)) continue;
          producerWork++;
          stack.push({ done: state.done | sub, stops: [...state.stops, sub] });
        }
        continue;
      }
      complete++;
      const evaluationWork =
        events.length * checks.length + readout.stops.length * checks.length + 1;
      spend(evaluationWork);
      producerWork += evaluationWork;
      const gateStops = [],
        readoutStops = [];
      let tick = r.preparationTicks,
        pos = 0,
        largest = 0;
      const first = new Map<string, number>(),
        last = new Map<string, number>(),
        reads = new Map<string, number>();
      for (const mask of state.stops) {
        const group = indices(mask),
          next = offset[group[0]!]!,
          basisChanges = group.filter((i) => switches[i]).map((i) => events[i]!.dataId);
        const moveStartTick = tick;
        tick +=
          Math.abs(next - pos) * r.shuttleTicksPerSite +
          (basisChanges.length ? r.basisChangeTicks : 0);
        const gateStartTick = tick;
        tick += r.gateTicks;
        for (const i of group) {
          const id = events[i]!.checkId;
          if (!first.has(id)) first.set(id, gateStartTick);
          last.set(id, tick);
        }
        gateStops.push({
          offset: next,
          interactionIds: group.map((i) => events[i]!.id),
          basisChanges,
          moveStartTick,
          gateStartTick,
          gateEndTick: tick,
        });
        pos = next;
        largest = Math.max(largest, Math.abs(pos));
      }
      for (const [i, next] of readout.stops.entries()) {
        const moveStartTick = tick;
        tick += Math.abs(next - pos) * r.shuttleTicksPerSite + r.readoutBasisTicks;
        const measurementStartTick = tick;
        const checkIds = readout.assignments.filter((x) => x.stopIndex === i).map((x) => x.checkId);
        for (const id of checkIds) reads.set(id, tick);
        tick += r.measurementTicks;
        readoutStops.push({
          offset: next,
          checkIds,
          moveStartTick,
          measurementStartTick,
          measurementEndTick: tick,
        });
        pos = next;
        largest = Math.max(largest, Math.abs(pos));
      }
      const returnTravelTicks = Math.abs(pos) * r.shuttleTicksPerSite;
      tick += returnTravelTicks + r.resetTicks;
      const ledger = checks.map((checkId) => ({
        checkId,
        firstGateTick: first.get(checkId)!,
        lastGateEndTick: last.get(checkId)!,
        readoutTick: reads.get(checkId)!,
        lifetimeTicks: reads.get(checkId)! - first.get(checkId)!,
        waitTicks: reads.get(checkId)! - last.get(checkId)!,
      }));
      const maximumLifetimeTicks = Math.max(...ledger.map((x) => x.lifetimeTicks)),
        sumLifetimeTicks = ledger.reduce((s, x) => s + x.lifetimeTicks, 0),
        sumWaitTicks = ledger.reduce((s, x) => s + x.waitTicks, 0),
        maximumWaitTicks = Math.max(...ledger.map((x) => x.waitTicks));
      if (tick > r.maximumCycleTicks || maximumLifetimeTicks > r.maximumAncillaLifetimeTicks)
        continue;
      eligible++;
      const candidate = {
        gateStops,
        readoutStops,
        checks: ledger,
        maximumLifetimeTicks,
        sumLifetimeTicks,
        cycleTicks: tick,
        sumWaitTicks,
        maximumWaitTicks,
        largestOffset: largest,
        returnTravelTicks,
      };
      if (!best || compare(candidate, best) < 0) best = candidate;
    }
    if (
      producerNodes > r.maximumSearchNodes ||
      producerWork > r.maximumSearchWork ||
      !best ||
      complete !== c.completeSchedules ||
      eligible !== c.eligibleSchedules
    )
      return mismatch('Original complete fixed-model timing population or optimum differs');
    const digest = createHash('sha256')
      .update(JSON.stringify([r, readout.artifactDigest, best, complete, eligible]))
      .digest('hex');
    if (
      !Object.is(p.status, 'certified-optimal-fixed-packed-spin-rail-timing') ||
      !Object.is(
        p.scope,
        'finite-fixed-packed-single-conveyor-order-preserving-serialized-timing',
      ) ||
      JSON.stringify([
        c.timing,
        c.artifactDigest,
        c.originalOrderPreserved,
        c.globalTimingBeyondFixedModelEstablished,
        c.circuitDistanceEstablished,
        c.hardwareExecuted,
      ]) !== JSON.stringify([best, digest, true, false, false, false])
    )
      return mismatch(
        'Original optimal order-preserving lifetime/resource timing or scope differs',
      );
    return {
      status: 'verified-optimal-fixed-packed-spin-rail-timing' as const,
      certificate: { timing: best, artifactDigest: digest, hardwareExecuted: false as const },
    };
  } catch (error) {
    if (error instanceof Error && error.message === 'independent-packed-spin-timing-work-withheld')
      return { status: 'independent-packed-spin-timing-work-withheld' as const, certificate: null };
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
