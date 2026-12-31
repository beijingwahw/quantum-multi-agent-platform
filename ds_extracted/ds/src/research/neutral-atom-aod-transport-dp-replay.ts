import { createHash } from 'node:crypto';
import type {
  NeutralAtomAodTransportRequest,
  optimizeNeutralAtomAodTransport,
} from './neutral-atom-aod-transport-dp.js';
import type { NeutralAtomAodStrokeRequest } from './neutral-atom-aod-stroke.js';
import {
  evaluateNeutralAtomAodStrokeIndependently,
  verifyNeutralAtomAodStrokeEvidence,
} from './neutral-atom-aod-stroke-replay.js';
type Evidence = ReturnType<typeof optimizeNeutralAtomAodTransport>;
type Edge = { next: number; duration: bigint };
export interface NeutralAtomAodTransportReplayReport {
  readonly valid: boolean;
  readonly status: 'verified' | 'proof-mismatch' | 'independent-work-exhausted';
  readonly error: string | null;
  readonly independentWork: number;
}
/** Independently construct the reachable exact move-subset DAG with planar
 * evidence, then optimize backward from the terminal. Verify the original
 * path, reachable census and scoped optimum without the producer's DP. */
export function verifyNeutralAtomAodTransport(
  r: NeutralAtomAodTransportRequest,
  e: Evidence,
  maxIndependentWork: number,
): NeutralAtomAodTransportReplayReport {
  let independentWork = 0;
  const budgetError = 'Independent AOD transport work exhausted';
  try {
    const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
    if (
      ![r.minimumSeparation, r.maximumSpeedUnitsPerTick, r.maxWork, maxIndependentWork].every(
        positive,
      ) ||
      r.maxWork > 20000000 ||
      maxIndependentWork > 20000000 ||
      !Number.isSafeInteger(r.strokeOverheadTicks) ||
      r.strokeOverheadTicks < 0 ||
      r.atoms.length < 1 ||
      r.atoms.length > 64
    )
      throw new Error('Invalid independent AOD transport bounds');
    const perReplay = r.atoms.length * r.atoms.length + r.atoms.length + 1;
    const charge = (units: number) => {
      if (independentWork + units > maxIndependentWork) throw new Error(budgetError);
      independentWork += units;
    };
    const common = {
      contextId: r.contextId,
      coordinateUnit: r.coordinateUnit,
      tickUnit: r.tickUnit,
      minimumSeparation: r.minimumSeparation,
      maximumSpeedUnitsPerTick: r.maximumSpeedUnitsPerTick,
      requirePickupIntersectionClosure: r.requirePickupIntersectionClosure,
    };
    for (const end of ['from', 'to'] as const) {
      charge(perReplay);
      const proof = evaluateNeutralAtomAodStrokeIndependently({
        ...common,
        startTick: 0,
        endTick: 1,
        atoms: r.atoms.map((a) => ({ id: a.id, from: a[end], to: a[end], carriedByAod: false })),
      });
      if (!proof.admitted) throw new Error('Unsafe endpoint population');
    }
    const moving = r.atoms.flatMap((a, i) =>
      a.from[0] === a.to[0] && a.from[1] === a.to[1] ? [] : [i],
    );
    if (moving.length > 12) throw new Error('Independent AOD move width exceeded');
    const speed = BigInt(r.maximumSpeedUnitsPerTick),
      overhead = BigInt(r.strokeOverheadTicks);
    const ceilMove = (i: number) => {
      const a = r.atoms[i]!,
        distance =
          (BigInt(a.from[0]) - BigInt(a.to[0])) ** 2n + (BigInt(a.from[1]) - BigInt(a.to[1])) ** 2n;
      // Exact integer square root with descending Newton iteration, then ceil.
      let root = 1n << BigInt(Math.ceil(distance.toString(2).length / 2));
      for (;;) {
        const next = (root + distance / root) / 2n;
        if (next >= root) break;
        root = next;
      }
      const ceil = root * root === distance ? root : root + 1n;
      return (ceil + speed - 1n) / speed;
    };
    const durations = moving.map(ceilMove),
      lookup = new Map(moving.map((i, j) => [i, j])),
      all = (1 << moving.length) - 1;
    const safe = (x: bigint) => {
      if (x < 0n || x > BigInt(Number.MAX_SAFE_INTEGER))
        throw new Error('Independent AOD timing overflow');
      return Number(x);
    };
    const stroke = (state: number, batch: number, elapsed: bigint) => {
      let duration = 1n;
      for (let i = 0; i < moving.length; i++)
        if ((batch & (1 << i)) !== 0 && durations[i]! > duration) duration = durations[i]!;
      const request: NeutralAtomAodStrokeRequest = {
        ...common,
        startTick: safe(elapsed + overhead),
        endTick: safe(elapsed + overhead + duration),
        atoms: r.atoms.map((a, i) => {
          const bit = lookup.get(i),
            done = bit !== undefined && (state & (1 << bit)) !== 0,
            active = bit !== undefined && (batch & (1 << bit)) !== 0,
            from = done ? a.to : a.from;
          return { id: a.id, from, to: active ? a.to : from, carriedByAod: active };
        }),
      };
      return { request, duration: duration + overhead };
    };
    const reachable = new Set<number>([0]),
      queue = [0],
      graph = new Map<number, Edge[]>();
    let transitions = 0,
      feasible = 0;
    for (const state of queue) {
      const remaining = all ^ state,
        edges: Edge[] = [];
      // Ascending submasks in a BFS over reachability, rather than producer's
      // forward relaxation over numerical states and descending submasks.
      if (remaining !== 0)
        for (let batch = 0; ;) {
          batch = (batch - remaining) & remaining;
          if (batch === 0) break;
          charge(perReplay);
          transitions++;
          const s = stroke(state, batch, 0n);
          if (!evaluateNeutralAtomAodStrokeIndependently(s.request).admitted) continue;
          const next = state | batch;
          feasible++;
          edges.push({ next, duration: s.duration });
          if (!reachable.has(next)) {
            reachable.add(next);
            queue.push(next);
          }
        }
      graph.set(state, edges);
    }
    const backward = new Map<number, { ticks: bigint; strokes: number }>();
    if (reachable.has(all)) backward.set(all, { ticks: 0n, strokes: 0 });
    for (const state of [...reachable].sort((a, b) => b - a)) {
      for (const edge of graph.get(state) ?? []) {
        charge(1);
        const tail = backward.get(edge.next);
        if (!tail) continue;
        const val = { ticks: edge.duration + tail.ticks, strokes: tail.strokes + 1 },
          old = backward.get(state);
        if (!old || val.ticks < old.ticks || (val.ticks === old.ticks && val.strokes < old.strokes))
          backward.set(state, val);
      }
    }
    const optimum = backward.get(0);
    let state = 0,
      elapsed = 0n;
    for (const w of e.witness) {
      const active = w.stroke.atoms.filter((a) => a.carriedByAod).map((a) => a.id);
      let batch = 0;
      for (const id of active) {
        const atom = r.atoms.findIndex((a) => a.id === id),
          bit = lookup.get(atom);
        if (bit === undefined || (batch & (1 << bit)) !== 0 || (state & (1 << bit)) !== 0)
          throw new Error('Invalid original move witness identity');
        batch |= 1 << bit;
      }
      if (batch === 0) throw new Error('Empty original move witness');
      charge(perReplay);
      const s = stroke(state, batch, elapsed);
      if (
        JSON.stringify(s.request) !== JSON.stringify(w.stroke) ||
        !verifyNeutralAtomAodStrokeEvidence(s.request, w.proof).valid ||
        !w.proof.admitted
      )
        throw new Error('Original move witness geometry or timing mismatch');
      elapsed += s.duration;
      state |= batch;
    }
    if (
      optimum
        ? state !== all || elapsed !== optimum.ticks || e.witness.length !== optimum.strokes
        : e.witness.length !== 0
    )
      throw new Error('Original path does not match independent optimum');
    const producerWork = perReplay * (2 + transitions + e.witness.length);
    if (
      e.contextDigest !== createHash('sha256').update(JSON.stringify(r)).digest('hex') ||
      e.status !== (optimum ? 'minimum-ticks-proved' : 'infeasible-fixed-direct-moves') ||
      e.minimumTicks !== (optimum ? String(optimum.ticks) : null) ||
      e.strokes !== (optimum?.strokes ?? null) ||
      e.transferCount !== (optimum ? 2 * moving.length : null) ||
      e.transitions !== transitions ||
      e.feasibleTransitions !== feasible ||
      e.states !== reachable.size ||
      e.work !== producerWork ||
      producerWork > r.maxWork ||
      !Object.is(e.scope, 'fixed-destination-direct-move-pickup-drop-per-atom') ||
      !Object.is(e.hardwareAdvantageClaimAllowed, false)
    )
      throw new Error('Original transport population, scope or optimum mismatch');
    return { valid: true, status: 'verified', error: null, independentWork };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      valid: false,
      status: message === budgetError ? 'independent-work-exhausted' : 'proof-mismatch',
      error: message,
      independentWork,
    };
  }
}
