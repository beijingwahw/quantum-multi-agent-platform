import { createHash } from 'node:crypto';
import {
  optimizePackedSpinRailReadout,
  type PackedSpinRailReadoutRequest,
} from './packed-spin-rail-readout.js';
import { verifyPackedSpinRailReadout } from './packed-spin-rail-readout-replay.js';
type Basis = 'X' | 'Z';
export interface PackedSpinRailTimingRequest {
  readonly readout: PackedSpinRailReadoutRequest;
  /** Original orders for every check and every data qubit. No assertion that
   * the caller's original order has a particular circuit distance. */
  readonly checkOrders: ReadonlyArray<{
    readonly checkId: string;
    readonly basis: Basis;
    readonly interactionIds: readonly string[];
  }>;
  readonly dataOrders: ReadonlyArray<{
    readonly dataId: string;
    readonly initialBasis: Basis;
    readonly interactionIds: readonly string[];
  }>;
  readonly preparationTicks: number;
  readonly shuttleTicksPerSite: number;
  readonly gateTicks: number;
  readonly basisChangeTicks: number;
  readonly readoutBasisTicks: number;
  readonly measurementTicks: number;
  readonly resetTicks: number;
  readonly maximumCycleTicks: number;
  readonly maximumAncillaLifetimeTicks: number;
  readonly maximumSearchNodes: number;
  readonly maximumSearchWork: number;
  readonly maximumIndependentReadoutWork: number;
}
type GateStop = {
  offset: number;
  interactionIds: string[];
  basisChanges: string[];
  moveStartTick: number;
  gateStartTick: number;
  gateEndTick: number;
};
type ReadoutStop = {
  offset: number;
  checkIds: string[];
  moveStartTick: number;
  measurementStartTick: number;
  measurementEndTick: number;
};
export type PackedSpinRailTiming = {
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
/** Exact finite serialized one-conveyor timing at a fixed certified packed
 * placement and fixed verified readout assignment. Enumerate all legal
 * nonempty simultaneous ready subsets sharing one displacement. */
export interface PackedSpinRailTimingCertificate {
  readoutProof: ReturnType<typeof optimizePackedSpinRailReadout>;
  readoutReplay: ReturnType<typeof verifyPackedSpinRailReadout>;
  timing: PackedSpinRailTiming;
  completeSchedules: number;
  eligibleSchedules: number;
  artifactDigest: string;
  originalOrderPreserved: true;
  globalTimingBeyondFixedModelEstablished: false;
  circuitDistanceEstablished: false;
  hardwareExecuted: false;
}
export function optimizePackedSpinRailTiming(input: PackedSpinRailTimingRequest): {
  status: string;
  scope: 'finite-fixed-packed-single-conveyor-order-preserving-serialized-timing';
  producerDiagnostics?: { nodes: number; work: number };
  certificate: PackedSpinRailTimingCertificate | null;
} {
  const r = structuredClone(input),
    scope = 'finite-fixed-packed-single-conveyor-order-preserving-serialized-timing' as const;
  const placement = r.readout.placement,
    events = placement.interactions,
    safe = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi,
    basis = (x: unknown) => x === 'X' || x === 'Z';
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
    !safe(r.maximumIndependentReadoutWork, 1, 100000000)
  )
    throw new RangeError('Invalid bounded serialized single conveyor timing');
  const checkIds = placement.conveyorRails[0]!.checkIds,
    checkMap = new Map(r.checkOrders.map((x) => [x.checkId, x])),
    dataMap = new Map(r.dataOrders.map((x) => [x.dataId, x])),
    byId = new Map(events.map((x) => [x.id, x]));
  if (
    r.checkOrders.length !== checkIds.length ||
    checkMap.size !== checkIds.length ||
    r.dataOrders.length !== placement.dataIds.length ||
    dataMap.size !== placement.dataIds.length
  )
    throw new RangeError('Incomplete original check/data order population');
  const matchOrder = (list: readonly string[], expected: readonly string[]) =>
    list.length === expected.length &&
    new Set(list).size === list.length &&
    list.every((x) => expected.includes(x));
  for (const checkId of checkIds) {
    const x = checkMap.get(checkId);
    if (
      !x ||
      !basis(x.basis) ||
      !matchOrder(
        x.interactionIds,
        events.filter((e) => e.checkId === checkId).map((e) => e.id),
      )
    )
      throw new RangeError('Invalid original check gate order');
  }
  for (const dataId of placement.dataIds) {
    const x = dataMap.get(dataId);
    if (
      !x ||
      !basis(x.initialBasis) ||
      !matchOrder(
        x.interactionIds,
        events.filter((e) => e.dataId === dataId).map((e) => e.id),
      )
    )
      throw new RangeError('Invalid original data gate order');
  }
  const readoutProof = optimizePackedSpinRailReadout(r.readout),
    readoutReplay = verifyPackedSpinRailReadout(
      r.readout,
      readoutProof,
      r.maximumIndependentReadoutWork,
    );
  if (!readoutProof.certificate || !readoutReplay.certificate)
    return {
      status: 'packed-spin-timing-readout-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const verifiedReadout = readoutReplay.certificate;
  const originalPlacement = readoutProof.certificate.placementReplay.certificate;
  if (!originalPlacement) throw new Error('Original placement proof missing');
  const offsets = new Map(
    originalPlacement.placement.offsets.map((x) => [x.interactionId, x.offset]),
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
  const needsBasis = (event: string) => {
    const e = byId.get(event)!,
      data = dataMap.get(e.dataId)!,
      i = data.interactionIds.indexOf(event);
    return (
      (i === 0 ? data.initialBasis : gateBasis.get(data.interactionIds[i - 1]!)!) !==
      gateBasis.get(event)!
    );
  };
  const objective = (t: PackedSpinRailTiming) => [
    t.maximumLifetimeTicks,
    t.sumLifetimeTicks,
    t.cycleTicks,
    t.sumWaitTicks,
    t.maximumWaitTicks,
    t.largestOffset,
  ];
  const cmp = (x: PackedSpinRailTiming, y: PackedSpinRailTiming) => {
    const a = objective(x),
      b = objective(y);
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
    const aa = JSON.stringify(x.gateStops.map((x) => x.interactionIds)),
      bb = JSON.stringify(y.gateStops.map((x) => x.interactionIds));
    return aa < bb ? -1 : aa > bb ? 1 : 0;
  };
  let nodes = 0,
    work = 0,
    complete = 0,
    eligible = 0;
  const best: { value: PackedSpinRailTiming | null } = { value: null };
  const spend = (n = 1) => {
    work += n;
    if (work > r.maximumSearchWork) throw new Error('packed-spin-timing-search-work-withheld');
  };
  const evaluate = (stops: GateStop[], tick: number, offset: number) => {
    spend(events.length * checkIds.length + verifiedReadout.stops.length * checkIds.length + 1);
    complete++;
    const readoutStops: ReadoutStop[] = [],
      readoutByCheck = new Map<string, number>();
    let largest = Math.max(...stops.map((s) => Math.abs(s.offset)));
    for (const [i, p] of verifiedReadout.stops.entries()) {
      const moveStartTick = tick;
      tick += Math.abs(p - offset) * r.shuttleTicksPerSite + r.readoutBasisTicks;
      const checkIds = verifiedReadout.assignments
          .filter((x) => x.stopIndex === i)
          .map((x) => x.checkId),
        measurementStartTick = tick;
      for (const id of checkIds) readoutByCheck.set(id, tick);
      tick += r.measurementTicks;
      readoutStops.push({
        offset: p,
        checkIds,
        moveStartTick,
        measurementStartTick,
        measurementEndTick: tick,
      });
      offset = p;
      largest = Math.max(largest, Math.abs(p));
    }
    const returnTravelTicks = Math.abs(offset) * r.shuttleTicksPerSite;
    tick += returnTravelTicks + r.resetTicks;
    const checks = checkIds.map((checkId) => {
      const matching = stops.filter((s) =>
          s.interactionIds.some((id) => byId.get(id)!.checkId === checkId),
        ),
        firstGateTick = matching[0]!.gateStartTick,
        lastGateEndTick = matching[matching.length - 1]!.gateEndTick,
        readoutTick = readoutByCheck.get(checkId)!;
      return {
        checkId,
        firstGateTick,
        lastGateEndTick,
        readoutTick,
        lifetimeTicks: readoutTick - firstGateTick,
        waitTicks: readoutTick - lastGateEndTick,
      };
    });
    const maximumLifetimeTicks = Math.max(...checks.map((x) => x.lifetimeTicks)),
      sumLifetimeTicks = checks.reduce((s, x) => s + x.lifetimeTicks, 0),
      sumWaitTicks = checks.reduce((s, x) => s + x.waitTicks, 0),
      maximumWaitTicks = Math.max(...checks.map((x) => x.waitTicks));
    if (tick > r.maximumCycleTicks || maximumLifetimeTicks > r.maximumAncillaLifetimeTicks) return;
    eligible++;
    const value: PackedSpinRailTiming = {
      gateStops: stops,
      readoutStops,
      checks,
      maximumLifetimeTicks,
      sumLifetimeTicks,
      cycleTicks: tick,
      sumWaitTicks,
      maximumWaitTicks,
      largestOffset: largest,
      returnTravelTicks,
    };
    if (!best.value || cmp(value, best.value) < 0) best.value = value;
  };
  const visit = (done: ReadonlySet<string>, offset: number, tick: number, stops: GateStop[]) => {
    if (++nodes > r.maximumSearchNodes) throw new Error('packed-spin-timing-search-node-withheld');
    spend(events.length);
    if (done.size === events.length) {
      evaluate(stops, tick, offset);
      return;
    }
    const ready = events.filter(
        (e) => !done.has(e.id) && dependencies.get(e.id)!.every((x) => done.has(x)),
      ),
      groups = new Map<number, string[]>();
    for (const e of ready) {
      const p = offsets.get(e.id)!,
        group = groups.get(p);
      if (group) group.push(e.id);
      else groups.set(p, [e.id]);
    }
    for (const [p, group] of groups)
      for (let mask = 1; mask < 2 ** group.length; mask++) {
        spend();
        const interactionIds = group.filter((_, i) => mask & (1 << i)),
          basisChanges = interactionIds.filter(needsBasis).map((x) => byId.get(x)!.dataId);
        const gateStartTick =
            tick +
            Math.abs(p - offset) * r.shuttleTicksPerSite +
            (basisChanges.length ? r.basisChangeTicks : 0),
          gateEndTick = gateStartTick + r.gateTicks;
        visit(new Set([...done, ...interactionIds]), p, gateEndTick, [
          ...stops,
          {
            offset: p,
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
    visit(new Set(), 0, r.preparationTicks, []);
    if (!best.value)
      return { status: 'no-declared-fixed-packed-spin-timing' as const, scope, certificate: null };
    const timing = best.value,
      artifactDigest = createHash('sha256')
        .update(JSON.stringify([r, verifiedReadout.artifactDigest, timing, complete, eligible]))
        .digest('hex');
    return {
      status: 'certified-optimal-fixed-packed-spin-rail-timing' as const,
      scope,
      producerDiagnostics: { nodes, work },
      certificate: {
        readoutProof,
        readoutReplay,
        timing,
        completeSchedules: complete,
        eligibleSchedules: eligible,
        artifactDigest,
        originalOrderPreserved: true as const,
        globalTimingBeyondFixedModelEstablished: false as const,
        circuitDistanceEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    if (
      error instanceof Error &&
      [
        'packed-spin-timing-search-work-withheld',
        'packed-spin-timing-search-node-withheld',
      ].includes(error.message)
    )
      return {
        status: 'packed-spin-rail-timing-search-withheld' as const,
        scope,
        certificate: null,
      };
    throw error;
  }
}
