import { createHash } from 'node:crypto';
import {
  optimizePackedSpinRailReadout,
  type PackedSpinRailReadoutRequest,
} from './packed-spin-rail-readout.js';
import { verifyPackedSpinRailReadout } from './packed-spin-rail-readout-replay.js';
import type { PackedSpinRailTimingRequest } from './packed-spin-rail-timing.js';
export interface PackedDualSpinConveyorTimingRequest extends Omit<
  PackedSpinRailTimingRequest,
  'readout'
> {
  readonly readouts: readonly [PackedSpinRailReadoutRequest, PackedSpinRailReadoutRequest];
}
type GateStop = {
  offsets: number[];
  interactionIds: string[];
  basisChanges: string[];
  moveStartTick: number;
  gateStartTick: number;
  gateEndTick: number;
};
type ReadoutStop = {
  offsets: number[];
  readoutRailIds: string[];
  checkIds: string[];
  moveStartTick: number;
  measurementStartTick: number;
  measurementEndTick: number;
};
export type PackedDualSpinTiming = {
  gateStops: GateStop[];
  readoutStops: ReadoutStop[];
  checks: Array<{
    checkId: string;
    firstGateTick: number;
    lastGateEndTick: number;
    readoutTick: number;
    lifetimeTicks: number;
    waitTicks: number;
  }>;
  maximumLifetimeTicks: number;
  sumLifetimeTicks: number;
  cycleTicks: number;
  sumWaitTicks: number;
  maximumWaitTicks: number;
  largestOffset: number;
  returnTravelTicks: number;
};
/** Two independent conveyor rails with globally synchronized stop
 * batches: selected rails move simultaneously, unselected rails stay.
 * Enumerate all ready legal gate subsets and both-rail readout merges. */
export interface PackedDualSpinTimingCertificate {
  readoutProofs: Array<ReturnType<typeof optimizePackedSpinRailReadout>>;
  readoutReplays: Array<ReturnType<typeof verifyPackedSpinRailReadout>>;
  timing: PackedDualSpinTiming;
  completeSchedules: number;
  eligibleSchedules: number;
  artifactDigest: string;
  originalOrderPreserved: true;
  globalAsynchronousTimingEstablished: false;
  circuitDistanceEstablished: false;
  hardwareExecuted: false;
}
export function optimizePackedDualSpinConveyorTiming(input: PackedDualSpinConveyorTimingRequest): {
  status: string;
  scope: 'finite-fixed-packed-dual-conveyor-synchronized-order-preserving-timing';
  producerDiagnostics?: { nodes: number; work: number };
  certificate: PackedDualSpinTimingCertificate | null;
} {
  const r = structuredClone(input),
    scope = 'finite-fixed-packed-dual-conveyor-synchronized-order-preserving-timing' as const,
    placement = r.readouts[0].placement,
    events = placement.interactions;
  const safe = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi,
    basis = (x: unknown) => x === 'X' || x === 'Z';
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
    !safe(r.maximumIndependentReadoutWork, 1, 100000000)
  )
    throw new RangeError('Invalid common packed dual-conveyor timing model');
  const checks = placement.conveyorRails.flatMap((x) => x.checkIds),
    byId = new Map(events.map((x) => [x.id, x])),
    checkMap = new Map(r.checkOrders.map((x) => [x.checkId, x])),
    dataMap = new Map(r.dataOrders.map((x) => [x.dataId, x])),
    railByCheck = new Map(
      placement.conveyorRails.flatMap((rail, i) => rail.checkIds.map((id) => [id, i] as const)),
    );
  if (
    r.checkOrders.length !== checks.length ||
    checkMap.size !== checks.length ||
    r.dataOrders.length !== placement.dataIds.length ||
    dataMap.size !== placement.dataIds.length
  )
    throw new RangeError('Original dual rail order population incomplete');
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
      throw new RangeError('Invalid original check gate order');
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
      throw new RangeError('Invalid original data gate order');
  }
  const readoutProofs: Array<ReturnType<typeof optimizePackedSpinRailReadout>> = [],
    readoutReplays: Array<ReturnType<typeof verifyPackedSpinRailReadout>> = [];
  const verifiedReadouts: Array<
    NonNullable<ReturnType<typeof verifyPackedSpinRailReadout>['certificate']>
  > = [];
  let digest: string | null = null;
  for (const request of r.readouts) {
    const proof = optimizePackedSpinRailReadout(request),
      replay = verifyPackedSpinRailReadout(request, proof, r.maximumIndependentReadoutWork);
    if (!proof.certificate || !replay.certificate || !proof.certificate.placementReplay.certificate)
      return {
        status: 'packed-dual-spin-readout-proof-withheld' as const,
        scope,
        certificate: null,
      };
    const actual = proof.certificate.placementReplay.certificate.artifactDigest;
    if (digest !== null && actual !== digest)
      throw new Error('Original two conveyor placements differ');
    digest = actual;
    readoutProofs.push(proof);
    readoutReplays.push(replay);
    verifiedReadouts.push(replay.certificate);
  }
  const offsets = new Map(
    readoutProofs[0]!.certificate!.placementReplay.certificate!.placement.offsets.map((x) => [
      x.interactionId,
      x.offset,
    ]),
  );
  const dependencies = new Map(
    events.map((e) => {
      const check = checkMap.get(e.checkId)!.interactionIds,
        data = dataMap.get(e.dataId)!.interactionIds,
        ci = check.indexOf(e.id),
        di = data.indexOf(e.id);
      return [e.id, [...(ci > 0 ? [check[ci - 1]!] : []), ...(di > 0 ? [data[di - 1]!] : [])]];
    }),
  );
  const gateBasis = new Map(events.map((e) => [e.id, checkMap.get(e.checkId)!.basis]));
  const needsBasis = (id: string) => {
    const e = byId.get(id)!,
      d = dataMap.get(e.dataId)!,
      i = d.interactionIds.indexOf(id);
    return (
      (i === 0 ? d.initialBasis : gateBasis.get(d.interactionIds[i - 1]!)!) !== gateBasis.get(id)!
    );
  };
  const move = (from: readonly number[], to: readonly number[]) =>
    Math.max(...to.map((v, i) => Math.abs(v - from[i]!))) * r.shuttleTicksPerSite;
  const obj = (x: PackedDualSpinTiming) => [
    x.maximumLifetimeTicks,
    x.sumLifetimeTicks,
    x.cycleTicks,
    x.sumWaitTicks,
    x.maximumWaitTicks,
    x.largestOffset,
  ];
  const compare = (x: PackedDualSpinTiming, y: PackedDualSpinTiming) => {
    const a = obj(x),
      b = obj(y);
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
    const aa = JSON.stringify([
        x.gateStops.map((x) => x.interactionIds),
        x.readoutStops.map((x) => x.readoutRailIds),
      ]),
      bb = JSON.stringify([
        y.gateStops.map((x) => x.interactionIds),
        y.readoutStops.map((x) => x.readoutRailIds),
      ]);
    return aa < bb ? -1 : aa > bb ? 1 : 0;
  };
  const best: { value: PackedDualSpinTiming | null } = { value: null };
  let nodes = 0,
    work = 0,
    complete = 0,
    eligible = 0;
  const spend = (n = 1) => {
    work += n;
    if (work > r.maximumSearchWork) throw new Error('packed-dual-spin-timing-work-withheld');
  };
  const node = () => {
    if (++nodes > r.maximumSearchNodes) throw new Error('packed-dual-spin-timing-work-withheld');
  };
  const evaluate = (
    gateStops: GateStop[],
    readoutStops: ReadoutStop[],
    tick: number,
    offsets: number[],
  ) => {
    node();
    complete++;
    spend(events.length * checks.length + readoutStops.length * checks.length);
    const returnTravelTicks = move(offsets, [0, 0]);
    tick += returnTravelTicks + r.resetTicks;
    const ledger = checks.map((checkId) => {
      const g = gateStops.filter((s) =>
          s.interactionIds.some((id) => byId.get(id)!.checkId === checkId),
        ),
        firstGateTick = g[0]!.gateStartTick,
        lastGateEndTick = g[g.length - 1]!.gateEndTick,
        readoutTick = readoutStops.find((s) => s.checkIds.includes(checkId))!.measurementStartTick;
      return {
        checkId,
        firstGateTick,
        lastGateEndTick,
        readoutTick,
        lifetimeTicks: readoutTick - firstGateTick,
        waitTicks: readoutTick - lastGateEndTick,
      };
    });
    const maximumLifetimeTicks = Math.max(...ledger.map((x) => x.lifetimeTicks)),
      sumLifetimeTicks = ledger.reduce((s, x) => s + x.lifetimeTicks, 0),
      sumWaitTicks = ledger.reduce((s, x) => s + x.waitTicks, 0),
      maximumWaitTicks = Math.max(...ledger.map((x) => x.waitTicks)),
      largestOffset = Math.max(
        ...gateStops.flatMap((x) => x.offsets.map(Math.abs)),
        ...readoutStops.flatMap((x) => x.offsets.map(Math.abs)),
      );
    if (tick > r.maximumCycleTicks || maximumLifetimeTicks > r.maximumAncillaLifetimeTicks) return;
    eligible++;
    const value = {
      gateStops,
      readoutStops,
      checks: ledger,
      maximumLifetimeTicks,
      sumLifetimeTicks,
      cycleTicks: tick,
      sumWaitTicks,
      maximumWaitTicks,
      largestOffset,
      returnTravelTicks,
    };
    if (!best.value || compare(value, best.value) < 0) best.value = value;
  };
  const read = (
    gateStops: GateStop[],
    indices: number[],
    position: number[],
    tick: number,
    stops: ReadoutStop[],
  ) => {
    node();
    spend(1);
    const ready = [0, 1].filter((i) => indices[i]! < verifiedReadouts[i]!.stops.length);
    if (!ready.length) {
      evaluate(gateStops, stops, tick, position);
      return;
    }
    for (let mask = 1; mask < 2 ** ready.length; mask++) {
      const selected = ready.filter((_, i) => mask & (1 << i)),
        next = [...position],
        nextIndices = [...indices],
        checkIds: string[] = [],
        readoutRailIds: string[] = [];
      for (const i of selected) {
        const row = verifiedReadouts[i]!,
          p = indices[i]!;
        next[i] = row.stops[p]!;
        nextIndices[i]!++;
        checkIds.push(...row.assignments.filter((x) => x.stopIndex === p).map((x) => x.checkId));
        readoutRailIds.push(placement.conveyorRails[i]!.id);
      }
      const measurementStartTick = tick + move(position, next) + r.readoutBasisTicks,
        measurementEndTick = measurementStartTick + r.measurementTicks;
      read(gateStops, nextIndices, next, measurementEndTick, [
        ...stops,
        {
          offsets: next,
          readoutRailIds,
          checkIds,
          moveStartTick: tick,
          measurementStartTick,
          measurementEndTick,
        },
      ]);
    }
  };
  const visit = (
    done: ReadonlySet<string>,
    position: number[],
    tick: number,
    gateStops: GateStop[],
  ) => {
    node();
    spend(events.length);
    if (done.size === events.length) {
      read(gateStops, [0, 0], position, tick, []);
      return;
    }
    const ready = events.filter(
      (e) => !done.has(e.id) && dependencies.get(e.id)!.every((x) => done.has(x)),
    );
    for (let mask = 1; mask < 2 ** ready.length; mask++) {
      spend();
      const chosen = ready.filter((_, i) => mask & (1 << i)),
        next = [...position],
        active = new Map<number, number>();
      let ok = true;
      for (const e of chosen) {
        const i = railByCheck.get(e.checkId)!,
          offset = offsets.get(e.id)!;
        if (active.has(i) && active.get(i) !== offset) {
          ok = false;
          break;
        }
        active.set(i, offset);
        next[i] = offset;
      }
      if (!ok) continue;
      const interactionIds = chosen.map((e) => e.id),
        basisChanges = interactionIds.filter(needsBasis).map((id) => byId.get(id)!.dataId),
        gateStartTick =
          tick + move(position, next) + (basisChanges.length ? r.basisChangeTicks : 0),
        gateEndTick = gateStartTick + r.gateTicks;
      visit(new Set([...done, ...interactionIds]), next, gateEndTick, [
        ...gateStops,
        {
          offsets: next,
          interactionIds,
          basisChanges,
          moveStartTick: tick,
          gateStartTick,
          gateEndTick,
        },
      ]);
    }
  };
  try {
    visit(new Set(), [0, 0], r.preparationTicks, []);
    if (!best.value)
      return {
        status: 'no-declared-fixed-dual-spin-conveyor-timing' as const,
        scope,
        certificate: null,
      };
    const timing = best.value,
      artifactDigest = createHash('sha256')
        .update(
          JSON.stringify([
            r,
            verifiedReadouts.map((x) => x.artifactDigest),
            timing,
            complete,
            eligible,
          ]),
        )
        .digest('hex');
    return {
      status: 'certified-optimal-fixed-packed-dual-spin-conveyor-timing' as const,
      scope,
      producerDiagnostics: { nodes, work },
      certificate: {
        readoutProofs,
        readoutReplays,
        timing,
        completeSchedules: complete,
        eligibleSchedules: eligible,
        artifactDigest,
        originalOrderPreserved: true as const,
        globalAsynchronousTimingEstablished: false as const,
        circuitDistanceEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    if (error instanceof Error && error.message === 'packed-dual-spin-timing-work-withheld')
      return { status: 'packed-dual-spin-timing-work-withheld' as const, scope, certificate: null };
    throw error;
  }
}
