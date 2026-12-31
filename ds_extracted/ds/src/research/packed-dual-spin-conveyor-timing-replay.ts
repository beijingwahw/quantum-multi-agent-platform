import { createHash } from 'node:crypto';
import { verifyPackedSpinRailReadout } from './packed-spin-rail-readout-replay.js';
import type {
  PackedDualSpinConveyorTimingRequest,
  PackedDualSpinTiming,
  optimizePackedDualSpinConveyorTiming,
} from './packed-dual-spin-conveyor-timing.js';
export type PackedDualSpinConveyorTimingReport = ReturnType<
  typeof optimizePackedDualSpinConveyorTiming
>;
/** Independent ready bit-mask traversal and enumeration of all monotone
 * two-rail readout grid paths, then reconstruct synchronized timing. */
export function verifyPackedDualSpinConveyorTiming(
  input: PackedDualSpinConveyorTimingRequest,
  claimed: PackedDualSpinConveyorTimingReport,
  maxIndependentWork: number,
): {
  status: string;
  reason?: string;
  certificate: {
    timing: PackedDualSpinTiming;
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
    const placement = r.readouts[0].placement,
      events = placement.interactions,
      safe = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi,
      basis = (x: string) => x === 'X' || x === 'Z';
    if (
      !Object.is(r.readouts.length, 2) ||
      placement.conveyorRails.length !== 2 ||
      JSON.stringify(placement) !== JSON.stringify(r.readouts[1].placement) ||
      r.readouts.some((x, i) => x.conveyorRailId !== placement.conveyorRails[i]!.id) ||
      !safe(events.length, 1, 12) ||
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
      !safe(maxIndependentWork, 1, 100000000) ||
      c.readoutProofs.length !== 2 ||
      c.readoutReplays.length !== 2
    )
      return mismatch('Original common dual-conveyor timing manifest invalid');
    const checks = placement.conveyorRails.flatMap((x) => x.checkIds),
      checkMap = new Map(r.checkOrders.map((x) => [x.checkId, x])),
      dataMap = new Map(r.dataOrders.map((x) => [x.dataId, x]));
    if (
      r.checkOrders.length !== checks.length ||
      checkMap.size !== checks.length ||
      r.dataOrders.length !== placement.dataIds.length ||
      dataMap.size !== placement.dataIds.length
    )
      return mismatch('Original dual order population incomplete');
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
    const readouts = [],
      placements = [];
    for (const [i, request] of r.readouts.entries()) {
      const proof = c.readoutProofs[i]!,
        replay = verifyPackedSpinRailReadout(request, proof, r.maximumIndependentReadoutWork);
      if (
        !replay.certificate ||
        JSON.stringify(replay) !== JSON.stringify(c.readoutReplays[i]) ||
        !proof.certificate?.placementReplay.certificate
      )
        return mismatch('Original sensor readout or packed placement proof differs');
      readouts.push(replay.certificate);
      placements.push(proof.certificate.placementReplay.certificate);
    }
    if (placements[0]!.artifactDigest !== placements[1]!.artifactDigest)
      return mismatch('Original two rail packed placements differ');
    const placed = placements[0]!.placement,
      eventIndex = new Map(events.map((e, i) => [e.id, i])),
      offset = events.map((e) => placed.offsets.find((x) => x.interactionId === e.id)!.offset),
      rail = events.map((e) =>
        placement.conveyorRails.findIndex((x) => x.checkIds.includes(e.checkId)),
      ),
      bits = events.map((_, i) => 1 << i),
      full = (1 << events.length) - 1;
    const deps = events.map((e) => {
      let mask = 0;
      for (const list of [
        checkMap.get(e.checkId)!.interactionIds,
        dataMap.get(e.dataId)!.interactionIds,
      ]) {
        const i = list.indexOf(e.id);
        if (i > 0) mask |= bits[eventIndex.get(list[i - 1]!)!]!;
      }
      return mask;
    });
    const b = events.map((e) => checkMap.get(e.checkId)!.basis),
      switches = events.map((e, i) => {
        const order = dataMap.get(e.dataId)!,
          j = order.interactionIds.indexOf(e.id);
        return (
          (j === 0 ? order.initialBasis : b[eventIndex.get(order.interactionIds[j - 1]!)!]!) !==
          b[i]!
        );
      });
    let work = 0,
      complete = 0,
      eligible = 0;
    const spend = (n = 1) => {
      work += n;
      if (work > maxIndependentWork)
        throw new Error('independent-packed-dual-timing-work-withheld');
    };
    const readoutPaths: number[][] = [],
      grid: Array<{ i: number; j: number; path: number[] }> = [{ i: 0, j: 0, path: [] }],
      len0 = readouts[0]!.stops.length,
      len1 = readouts[1]!.stops.length;
    while (grid.length) {
      spend();
      const s = grid.pop()!;
      if (s.i === len0 && s.j === len1) {
        if (readoutPaths.length >= 100000)
          throw new Error('independent-packed-dual-timing-work-withheld');
        readoutPaths.push(s.path);
        continue;
      }
      for (let mask = 1; mask <= 3; mask++) {
        const i = s.i + (mask & 1 ? 1 : 0),
          j = s.j + (mask & 2 ? 1 : 0);
        if (i <= len0 && j <= len1) grid.push({ i, j, path: [...s.path, mask] });
      }
    }
    const stack: Array<{ done: number; path: number[] }> = [{ done: 0, path: [] }],
      indices = (mask: number) => events.flatMap((_, i) => (mask & bits[i]! ? [i] : []));
    let best: typeof c.timing | null = null;
    const move = (x: readonly number[], y: readonly number[]) =>
      Math.max(...x.map((v, i) => Math.abs(v - y[i]!))) * r.shuttleTicksPerSite;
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
      const aa = JSON.stringify([
          x.gateStops.map((s) => s.interactionIds),
          x.readoutStops.map((s) => s.readoutRailIds),
        ]),
        bb = JSON.stringify([
          y.gateStops.map((s) => s.interactionIds),
          y.readoutStops.map((s) => s.readoutRailIds),
        ]);
      return aa < bb ? -1 : aa > bb ? 1 : 0;
    };
    while (stack.length) {
      spend(events.length);
      const state = stack.pop()!;
      if (state.done !== full) {
        let ready = 0;
        for (let i = 0; i < events.length; i++)
          if (!(state.done & bits[i]!) && (state.done & deps[i]!) === deps[i]) ready |= bits[i]!;
        for (let sub = ready; sub; sub = (sub - 1) & ready) {
          spend();
          const chosen = indices(sub);
          if (
            [0, 1].some(
              (r) => new Set(chosen.filter((i) => rail[i] === r).map((i) => offset[i]!)).size > 1,
            )
          )
            continue;
          stack.push({ done: state.done | sub, path: [...state.path, sub] });
        }
        continue;
      }
      for (const readPath of readoutPaths) {
        spend(events.length * checks.length + readPath.length * checks.length + 1);
        complete++;
        const gateStops = [],
          readoutStops = [],
          first = new Map<string, number>(),
          last = new Map<string, number>(),
          reads = new Map<string, number>();
        let position = [0, 0],
          tick = r.preparationTicks,
          largest = 0;
        for (const mask of state.path) {
          const chosen = indices(mask),
            next = [...position],
            basisChanges = chosen.filter((i) => switches[i]).map((i) => events[i]!.dataId);
          for (const i of chosen) next[rail[i]!] = offset[i]!;
          const moveStartTick = tick;
          tick += move(position, next) + (basisChanges.length ? r.basisChangeTicks : 0);
          const gateStartTick = tick;
          tick += r.gateTicks;
          for (const i of chosen) {
            const id = events[i]!.checkId;
            if (!first.has(id)) first.set(id, gateStartTick);
            last.set(id, tick);
          }
          gateStops.push({
            offsets: next,
            interactionIds: chosen.map((i) => events[i]!.id),
            basisChanges,
            moveStartTick,
            gateStartTick,
            gateEndTick: tick,
          });
          position = next;
          largest = Math.max(largest, ...next.map(Math.abs));
        }
        const readIndices = [0, 0];
        for (const mask of readPath) {
          const next = [...position],
            checkIds: string[] = [],
            readoutRailIds: string[] = [];
          for (let i = 0; i < 2; i++)
            if (mask & (1 << i)) {
              const ix = readIndices[i]!,
                read = readouts[i]!;
              next[i] = read.stops[ix]!;
              readIndices[i]!++;
              checkIds.push(
                ...read.assignments.filter((a) => a.stopIndex === ix).map((a) => a.checkId),
              );
              readoutRailIds.push(placement.conveyorRails[i]!.id);
            }
          const moveStartTick = tick;
          tick += move(position, next) + r.readoutBasisTicks;
          const measurementStartTick = tick;
          for (const id of checkIds) reads.set(id, tick);
          tick += r.measurementTicks;
          readoutStops.push({
            offsets: next,
            readoutRailIds,
            checkIds,
            moveStartTick,
            measurementStartTick,
            measurementEndTick: tick,
          });
          position = next;
          largest = Math.max(largest, ...next.map(Math.abs));
        }
        const returnTravelTicks = move(position, [0, 0]);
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
    }
    if (!best || complete !== c.completeSchedules || eligible !== c.eligibleSchedules)
      return mismatch('Independent dual gate/readout schedule population differs');
    const digest = createHash('sha256')
      .update(JSON.stringify([r, readouts.map((x) => x.artifactDigest), best, complete, eligible]))
      .digest('hex');
    if (
      !Object.is(p.status, 'certified-optimal-fixed-packed-dual-spin-conveyor-timing') ||
      !Object.is(
        p.scope,
        'finite-fixed-packed-dual-conveyor-synchronized-order-preserving-timing',
      ) ||
      JSON.stringify([
        c.timing,
        c.artifactDigest,
        c.originalOrderPreserved,
        c.globalAsynchronousTimingEstablished,
        c.circuitDistanceEstablished,
        c.hardwareExecuted,
      ]) !== JSON.stringify([best, digest, true, false, false, false])
    )
      return mismatch('Original full synchronized dual-conveyor optimum or scope differs');
    return {
      status: 'verified-optimal-fixed-packed-dual-spin-conveyor-timing' as const,
      certificate: { timing: best, artifactDigest: digest, hardwareExecuted: false as const },
    };
  } catch (error) {
    if (error instanceof Error && error.message === 'independent-packed-dual-timing-work-withheld')
      return { status: 'independent-packed-dual-timing-work-withheld' as const, certificate: null };
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
