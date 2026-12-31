import { createHash } from 'node:crypto';
import {
  verifyNeutralAtomAodStroke,
  type NeutralAtomAodStrokeRequest,
} from './neutral-atom-aod-stroke.js';
type Position = readonly [number, number];
export interface NeutralAtomAodTransportRequest {
  readonly contextId: string;
  readonly coordinateUnit: string;
  readonly tickUnit: string;
  readonly minimumSeparation: number;
  readonly maximumSpeedUnitsPerTick: number;
  readonly requirePickupIntersectionClosure?: boolean | undefined;
  readonly strokeOverheadTicks: number;
  readonly maxWork: number;
  readonly atoms: ReadonlyArray<{
    readonly id: string;
    readonly from: Position;
    readonly to: Position;
  }>;
}
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
const nonneg = (n: number) => Number.isSafeInteger(n) && n >= 0;
const exact = (n: bigint) => {
  if (n < 0n || n > BigInt(Number.MAX_SAFE_INTEGER))
    throw new RangeError('AOD schedule integer interface overflow');
  return Number(n);
};
function ticks(a: Position, b: Position, speed: bigint) {
  const x = BigInt(a[0]) - BigInt(b[0]),
    y = BigInt(a[1]) - BigInt(b[1]),
    sq = x * x + y * y;
  let lo = 1n,
    hi = 1n;
  while ((hi * speed) ** 2n < sq) hi *= 2n;
  while (lo < hi) {
    const mid = (lo + hi) / 2n;
    if ((mid * speed) ** 2n >= sq) hi = mid;
    else lo = mid + 1n;
  }
  return lo;
}
/** Exact finite fixed-destination, no-waypoint AOD scheduling. DP state is
 * completed move subset; transitions are simultaneous strokes containing
 * any nonempty subset of outstanding moves. Full static/moving geometry and
 * shared line ordering are replayed per transition. */
export function optimizeNeutralAtomAodTransport(input: NeutralAtomAodTransportRequest) {
  const r = structuredClone(input),
    raw: unknown = r.atoms;
  if (
    !positive(r.minimumSeparation) ||
    !positive(r.maximumSpeedUnitsPerTick) ||
    !nonneg(r.strokeOverheadTicks) ||
    (r.requirePickupIntersectionClosure !== undefined &&
      typeof r.requirePickupIntersectionClosure !== 'boolean') ||
    !positive(r.maxWork) ||
    r.maxWork > 20000000 ||
    !Array.isArray(raw) ||
    raw.length < 1 ||
    raw.length > 64
  )
    throw new RangeError('Invalid bounded AOD transport request');
  const perReplay = r.atoms.length * r.atoms.length + r.atoms.length + 1;
  let work = 0;
  function charge() {
    work += perReplay;
    if (work > r.maxWork) throw new RangeError('AOD transport replay budget exhausted');
  }
  const common = {
    contextId: r.contextId,
    coordinateUnit: r.coordinateUnit,
    tickUnit: r.tickUnit,
    minimumSeparation: r.minimumSeparation,
    maximumSpeedUnitsPerTick: r.maximumSpeedUnitsPerTick,
    requirePickupIntersectionClosure: r.requirePickupIntersectionClosure,
  };
  for (const end of ['from', 'to'] as const) {
    charge();
    const stationary = verifyNeutralAtomAodStroke({
      ...common,
      startTick: 0,
      endTick: 1,
      atoms: r.atoms.map((a) => ({ id: a.id, from: a[end], to: a[end], carriedByAod: false })),
    });
    if (!stationary.admitted) throw new RangeError('Unsafe AOD endpoint population');
  }
  const moves = r.atoms.flatMap((a, i) =>
    a.from[0] === a.to[0] && a.from[1] === a.to[1] ? [] : [i],
  );
  if (moves.length > 12) throw new RangeError('AOD fixed move subset width exceeded');
  const duration = moves.map((i) =>
    ticks(r.atoms[i]!.from, r.atoms[i]!.to, BigInt(r.maximumSpeedUnitsPerTick)),
  );
  const index = new Map(moves.map((a, i) => [a, i]));
  const all = (1 << moves.length) - 1;
  type State = { cost: bigint; strokes: number; prior: number; batch: number };
  const dp = new Map<number, State>([[0, { cost: 0n, strokes: 0, prior: -1, batch: 0 }]]);
  let transitions = 0,
    feasibleTransitions = 0;
  function stroke(state: number, batch: number, start: bigint) {
    let d = 1n;
    for (let i = 0; i < moves.length; i++)
      if ((batch & (1 << i)) !== 0 && duration[i]! > d) d = duration[i]!;
    // Overhead is additive outside the actual movement interval.
    const movementStart = start + BigInt(r.strokeOverheadTicks);
    const request: NeutralAtomAodStrokeRequest = {
      ...common,
      startTick: exact(movementStart),
      endTick: exact(movementStart + d),
      atoms: r.atoms.map((a, i) => {
        const bit = index.get(i),
          done = bit !== undefined && (state & (1 << bit)) !== 0,
          active = bit !== undefined && (batch & (1 << bit)) !== 0,
          from = done ? a.to : a.from;
        return { id: a.id, from, to: active ? a.to : from, carriedByAod: active };
      }),
    };
    return { request, duration: d + BigInt(r.strokeOverheadTicks) };
  }
  for (let state = 0; state < all; state++) {
    const prev = dp.get(state);
    if (prev === undefined) continue;
    const remaining = all ^ state;
    for (let batch = remaining; batch !== 0; batch = (batch - 1) & remaining) {
      charge();
      transitions++;
      const candidate = stroke(state, batch, 0n);
      if (!verifyNeutralAtomAodStroke(candidate.request).admitted) continue;
      feasibleTransitions++;
      const next = state | batch,
        cost = prev.cost + candidate.duration,
        count = prev.strokes + 1,
        old = dp.get(next);
      if (old === undefined || cost < old.cost || (cost === old.cost && count < old.strokes))
        dp.set(next, { cost, strokes: count, prior: state, batch });
    }
  }
  const terminal = dp.get(all),
    route: Array<{ state: number; batch: number }> = [];
  if (terminal !== undefined) {
    let current = all;
    while (current !== 0) {
      const s = dp.get(current)!;
      route.push({ state: s.prior, batch: s.batch });
      current = s.prior;
    }
    route.reverse();
  }
  let elapsed = 0n,
    complete = 0;
  const witness = route.map((x) => {
    charge();
    if (x.state !== complete || (x.batch & complete) !== 0)
      throw new Error('Invalid AOD DP path replay');
    const step = stroke(x.state, x.batch, elapsed),
      proof = verifyNeutralAtomAodStroke(step.request);
    if (!proof.admitted) throw new Error('AOD DP path failed independent stroke replay');
    elapsed += step.duration;
    complete |= x.batch;
    return { stroke: step.request, proof };
  });
  if (
    terminal !== undefined &&
    (complete !== all || elapsed !== terminal.cost || witness.length !== terminal.strokes)
  )
    throw new Error('Incomplete AOD DP optimum witness');
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    status:
      terminal === undefined
        ? ('infeasible-fixed-direct-moves' as const)
        : ('minimum-ticks-proved' as const),
    minimumTicks: terminal?.cost.toString() ?? null,
    strokes: terminal?.strokes ?? null,
    transferCount: terminal === undefined ? null : 2 * moves.length,
    transitions,
    feasibleTransitions,
    states: dp.size,
    work,
    witness,
    scope: 'fixed-destination-direct-move-pickup-drop-per-atom' as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
