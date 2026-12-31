/** Staged-DEJMPS reservation trace, arXiv:2612.47008v1 §II-C/III-B.
 * Verifies logical memory roles and half-open operation occupancy. Outcomes
 * are declared, not a Bell-state or hardware performance simulation. */
interface Pair {
  readonly id: string;
  readonly expires: number;
}
type Active = {
  readonly id: string;
  readonly kind: "background" | "final";
  readonly finish: number;
  readonly keep: number;
  readonly sac: number;
};
interface Lane {
  g: Pair | null;
  b: Array<Pair | null>;
  star: number | null;
  active: Active | null;
}
type Base = { readonly at: number; readonly lane: number };
export type StagedBufferEvent = Base &
  (
    | {
        readonly type: "generate";
        readonly slot: number;
        readonly pairId: string;
        readonly expires: number;
      }
    | { readonly type: "promote"; readonly slot: number }
    | {
        readonly type: "start-background";
        readonly operationId: string;
        readonly keep: number;
        readonly sac: number;
        readonly finish: number;
      }
    | { readonly type: "request-final" }
    | {
        readonly type: "start-final";
        readonly operationId: string;
        readonly finish: number;
      }
    | {
        readonly type: "finish";
        readonly operationId: string;
        readonly success: boolean;
      }
    | { readonly type: "consume"; readonly expectedPairId: string }
  );
export interface StagedBufferRequest {
  readonly lanes: number;
  readonly backgroundPerLane: number;
  readonly maxFinalReservations: number;
  readonly events: readonly StagedBufferEvent[];
}
const integer = (x: number) => Number.isSafeInteger(x) && x >= 0;
const id = (x: string) => typeof x === "string" && !!x.trim();
export function verifyStagedBufferTrace(r: StagedBufferRequest) {
  if (
    !integer(r.lanes) ||
    r.lanes < 2 ||
    r.lanes > 64 ||
    !integer(r.backgroundPerLane) ||
    r.backgroundPerLane < 2 ||
    r.backgroundPerLane > 64 ||
    !integer(r.maxFinalReservations) ||
    r.maxFinalReservations < 1 ||
    r.maxFinalReservations >= r.lanes ||
    r.events.length > 100000 ||
    r.events.length * r.lanes * (r.backgroundPerLane + 1) > 10000000
  )
    throw new RangeError("Invalid staged buffer dimensions");
  const lanes: Lane[] = Array.from({ length: r.lanes }, () => ({
    g: null,
    b: new Array<Pair | null>(r.backgroundPerLane).fill(null),
    star: null,
    active: null,
  }));
  const pairs = new Set<string>(),
    ops = new Set<string>(),
    queue: number[] = [],
    consumed: Array<{ id: string; at: number; lane: number }> = [];
  let last = 0,
    minUnreserved = r.lanes,
    minEligible = r.lanes,
    peakFinal = 0;
  const eligible = (pair: Pair | null, at: number): pair is Pair =>
    pair !== null && at < pair.expires;
  const freeB = (lane: Lane, i: number) =>
    lane.active === null ||
    (lane.active.sac !== i &&
      (lane.active.kind === "final" || lane.active.keep !== i));
  const liveB = (lane: Lane, i: number, at: number) =>
    freeB(lane, i) && eligible(lane.b[i]!, at);
  const countFinal = () =>
    lanes.filter((l) => l.active?.kind === "final").length;
  const validSlot = (i: number) => integer(i) && i < r.backgroundPerLane;
  function expire(at: number) {
    for (const lane of lanes) {
      if (lane.active?.kind !== "final" && !eligible(lane.g, at)) lane.g = null;
      for (let i = 0; i < lane.b.length; i++)
        if (freeB(lane, i) && !eligible(lane.b[i]!, at)) {
          lane.b[i] = null;
          if (lane.star === i) lane.star = null;
        }
    }
    for (let i = queue.length - 1; i >= 0; i--) {
      const lane = lanes[queue[i]!]!;
      if (
        lane.active ||
        !eligible(lane.g, at) ||
        lane.star === null ||
        !liveB(lane, lane.star, at)
      )
        queue.splice(i, 1);
    }
  }
  for (const e of r.events) {
    if (!integer(e.at) || e.at < last || !integer(e.lane) || e.lane >= r.lanes)
      throw new RangeError("Invalid staged buffer event time/lane");
    if (lanes.some((l) => l.active && l.active.finish < e.at))
      throw new RangeError("Missing scheduled purification completion");
    last = e.at;
    expire(e.at);
    const lane = lanes[e.lane]!;
    const start = (operationId: string, finish: number) => {
      if (
        lane.active ||
        !id(operationId) ||
        ops.has(operationId) ||
        !integer(finish) ||
        finish <= e.at
      )
        throw new RangeError("Invalid or overlapping lane purification");
      ops.add(operationId);
    };
    const eventType: unknown = e.type;
    if (
      ![
        "generate",
        "promote",
        "start-background",
        "request-final",
        "start-final",
        "finish",
        "consume",
      ].includes(typeof eventType === "string" ? eventType : "")
    )
      throw new RangeError("Unknown buffer event");
    switch (e.type) {
      case "generate":
        if (
          !validSlot(e.slot) ||
          lane.b[e.slot] !== null ||
          !freeB(lane, e.slot) ||
          !id(e.pairId) ||
          pairs.has(e.pairId) ||
          !integer(e.expires) ||
          e.expires <= e.at
        )
          throw new RangeError(
            "Invalid background generation or occupied memory",
          );
        pairs.add(e.pairId);
        lane.b[e.slot] = { id: e.pairId, expires: e.expires };
        break;
      case "promote": {
        if (
          lane.g !== null ||
          lane.active?.kind === "final" ||
          !validSlot(e.slot) ||
          !liveB(lane, e.slot, e.at)
        )
          throw new RangeError("Invalid promotion to G");
        if (
          lane.star === e.slot &&
          lane.b.some((_, i) => i !== lane.star && liveB(lane, i, e.at))
        )
          throw new RangeError("Ordinary eligible B precedes B-star promotion");
        lane.g = lane.b[e.slot]!;
        lane.b[e.slot] = null;
        if (lane.star === e.slot) lane.star = null;
        break;
      }
      case "start-background":
        if (
          lane.g === null ||
          lane.star !== null ||
          !validSlot(e.keep) ||
          !validSlot(e.sac) ||
          e.keep === e.sac ||
          !liveB(lane, e.keep, e.at) ||
          !liveB(lane, e.sac, e.at)
        )
          throw new RangeError(
            "Promote first; background purification needs two eligible B and no B-star",
          );
        start(e.operationId, e.finish);
        lane.active = {
          id: e.operationId,
          kind: "background",
          finish: e.finish,
          keep: e.keep,
          sac: e.sac,
        };
        break;
      case "request-final":
        if (
          lane.active ||
          lane.star === null ||
          !eligible(lane.g, e.at) ||
          !liveB(lane, lane.star, e.at) ||
          queue.includes(e.lane)
        )
          throw new RangeError("Invalid final-stage admission request");
        queue.push(e.lane);
        break;
      case "start-final":
        if (
          queue[0] !== e.lane ||
          countFinal() >= r.maxFinalReservations ||
          lane.star === null ||
          !eligible(lane.g, e.at) ||
          !liveB(lane, lane.star, e.at)
        )
          throw new RangeError(
            "Final-stage FIFO, eligibility or reservation limit",
          );
        start(e.operationId, e.finish);
        queue.shift();
        lane.active = {
          id: e.operationId,
          kind: "final",
          finish: e.finish,
          keep: -1,
          sac: lane.star,
        };
        break;
      case "finish": {
        const active = lane.active;
        if (
          !id(e.operationId) ||
          active?.id !== e.operationId ||
          active.finish !== e.at ||
          typeof e.success !== "boolean"
        )
          throw new RangeError("Unmatched purification completion");
        const kept =
          active.kind === "background" ? lane.b[active.keep]! : lane.g;
        const other = lane.b[active.sac]!;
        if (e.success && (!eligible(kept, e.at) || !eligible(other, e.at)))
          throw new RangeError(
            "Purification success cannot revive expired physical memory",
          );
        lane.b[active.sac] = null;
        if (active.kind === "background") {
          lane.b[active.keep] = e.success ? kept : null;
          lane.star = e.success ? active.keep : null;
        } else {
          lane.g = e.success ? kept : null;
          lane.star = null;
        }
        lane.active = null;
        break;
      }
      case "consume":
        if (
          lane.active?.kind === "final" ||
          !eligible(lane.g, e.at) ||
          lane.g.id !== e.expectedPairId
        )
          throw new RangeError(
            "G pair is unavailable, expired or not the declared pair",
          );
        consumed.push({ id: lane.g.id, at: e.at, lane: e.lane });
        lane.g = null;
        if (queue.includes(e.lane)) queue.splice(queue.indexOf(e.lane), 1);
        break;
    }
    const reserved = countFinal();
    peakFinal = Math.max(peakFinal, reserved);
    minUnreserved = Math.min(minUnreserved, r.lanes - reserved);
    minEligible = Math.min(
      minEligible,
      lanes.filter((l) => l.active?.kind !== "final" && eligible(l.g, e.at))
        .length,
    );
  }
  return {
    physicalMemoriesPerNode: r.lanes * (r.backgroundPerLane + 1),
    peakFinalReservations: peakFinal,
    minUnreservedG: minUnreserved,
    minEligibleG: r.events.length === 0 ? 0 : minEligible,
    consumed,
    activeOperations: lanes.flatMap((lane, i) =>
      lane.active
        ? [{ lane: i, id: lane.active.id, finish: lane.active.finish }]
        : [],
    ),
    pendingAdmission: [...queue],
    scope:
      "declared-staged-purification-reservation-trace-not-fidelity-or-hardware" as const,
  };
}
