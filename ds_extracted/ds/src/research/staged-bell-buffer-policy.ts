/** Event replay of the staged DEJMPS admission policy, arXiv:2612.47008v1
 * Sec. II-C/III-B. Pair generations, cutoff ticks, random decision tickets
 * and outcomes are declared trace inputs. No physical fidelity simulation.
 */
interface Pair {
  readonly id: string;
  readonly expiresAt: number;
}
type Event =
  | {
      readonly kind: 'arrival';
      readonly tick: number;
      readonly lane: number;
      readonly slot: number;
      readonly pair: Pair;
    }
  | { readonly kind: 'scan'; readonly tick: number }
  | { readonly kind: 'consume'; readonly tick: number; readonly requestId: string }
  | {
      readonly kind: 'complete';
      readonly tick: number;
      readonly lane: number;
      readonly success: boolean;
      readonly output?: Pair;
    };
export interface StagedBellBufferRequest {
  readonly lanes: number;
  readonly backgroundSlots: number;
  readonly finalAdmissionLimit: number;
  readonly attemptNumerator: number;
  readonly attemptDenominator: number;
  /** Integer tickets in [0,attemptDenominator), consumed only on new inputs. */
  readonly decisionTickets: readonly number[];
  readonly events: readonly Event[];
  readonly maxWork: number;
}
type Active =
  | { stage: 'background'; slots: readonly [number, number]; inputs: readonly [Pair, Pair] }
  | { stage: 'final'; slot: number; inputs: readonly [Pair, Pair] };
export interface StagedBellLaneState {
  g: Pair | null;
  b: Array<Pair | null>;
  star: number | null;
  active: Active | null;
  lastCandidate: string | null;
}
const int = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
class Limit extends Error {}
export function replayStagedBellBuffer(r: StagedBellBufferRequest) {
  const m = r.lanes,
    n = r.backgroundSlots,
    cap = r.finalAdmissionLimit;
  if (
    !int(m, 2, 128) ||
    !int(n, 2, 32) ||
    !int(cap, 1, m - 1) ||
    !int(r.attemptDenominator, 1, 1000000) ||
    !int(r.attemptNumerator, 0, r.attemptDenominator) ||
    !int(r.events.length, 0, 20000) ||
    !int(r.maxWork, 1, 2_000_000) ||
    r.decisionTickets.length > 20000 ||
    r.decisionTickets.some((t) => !int(t, 0, r.attemptDenominator - 1))
  )
    throw new RangeError('Invalid staged Bell buffer trace');
  const lanes = Array.from({ length: m }, (): StagedBellLaneState => ({
    g: null,
    b: Array<Pair | null>(n).fill(null),
    star: null,
    active: null,
    lastCandidate: null,
  }));
  const ids = new Set<string>(),
    requestIds = new Set<string>();
  const queue: Array<{ lane: number; signature: string }> = [];
  const counters = {
    ticketsUsed: 0,
    backgroundStarts: 0,
    finalStarts: 0,
    consumed: 0,
    unserved: 0,
    promotions: 0,
    expired: 0,
    peakFinalActive: 0,
  };
  const trace: Array<{
    tick: number;
    kind: string;
    lane: number | null;
    pairIds: readonly string[];
    eligibleServiceMemories: number;
    unreservedServiceMemories: number;
    finalActive: number;
  }> = [];
  let tick = 0,
    work = 0,
    cursor = 0;
  function spend() {
    if (work >= r.maxWork) throw new Limit('work-budget-exhausted');
    work++;
  }
  function introduce(pair: Pair) {
    if (!pair.id || ids.has(pair.id) || !int(pair.expiresAt, tick + 1, 1_000_000_000))
      throw new RangeError('Invalid or reused Bell pair generation');
    ids.add(pair.id);
    return { ...pair };
  }
  const eligible = (p: Pair | null): p is Pair => p !== null && p.expiresAt > tick;
  const finalActive = () => lanes.filter((x) => x.active?.stage === 'final').length;
  const serviceAvailable = (lane: StagedBellLaneState) =>
    lane.active?.stage !== 'final' && eligible(lane.g);
  function log(kind: string, lane: number | null, pairIds: readonly string[] = []) {
    const active = finalActive();
    if (active > cap) throw new Error('Staged Bell admission cap invariant');
    counters.peakFinalActive = Math.max(counters.peakFinalActive, active);
    trace.push({
      tick,
      kind,
      lane,
      pairIds,
      eligibleServiceMemories: lanes.filter(serviceAvailable).length,
      unreservedServiceMemories: m - active,
      finalActive: active,
    });
  }
  function reservedB(lane: StagedBellLaneState, i: number) {
    return lane.active?.stage === 'background'
      ? lane.active.slots.includes(i)
      : lane.active?.stage === 'final' && lane.active.slot === i;
  }
  function expire() {
    for (const lane of lanes) {
      spend();
      if (lane.g !== null && lane.g.expiresAt <= tick && lane.active?.stage !== 'final') {
        lane.g = null;
        counters.expired++;
      }
      for (let i = 0; i < n; i++) {
        spend();
        const p = lane.b[i] ?? null;
        if (p !== null && p.expiresAt <= tick && !reservedB(lane, i)) {
          lane.b[i] = null;
          counters.expired++;
          if (lane.star === i) lane.star = null;
        }
      }
    }
  }
  function promote() {
    // Promotion before any new attempt, without touching reserved inputs.
    for (const [i, lane] of lanes.entries()) {
      spend();
      if (lane.g === null && lane.active?.stage !== 'final') {
        const available = lane.b.flatMap((p, j) => (eligible(p) && !reservedB(lane, j) ? [j] : []));
        const ordinary = available.find((j) => j !== lane.star),
          use = ordinary ?? available[0];
        if (use !== undefined) {
          lane.g = lane.b[use]!;
          lane.b[use] = null;
          if (lane.star === use) lane.star = null;
          counters.promotions++;
          log('promote', i, [lane.g.id]);
        }
      }
    }
  }
  function scan() {
    promote();
    for (const [i, lane] of lanes.entries()) {
      spend();
      if (lane.active === null && lane.star === null && r.attemptNumerator > 0) {
        const selected = lane.b.flatMap((p, j) => (eligible(p) ? [j] : [])).slice(0, 2);
        if (selected.length < 2) {
          lane.lastCandidate = null;
          continue;
        }
        const a = selected[0]!,
          b = selected[1]!,
          inputs = [lane.b[a]!, lane.b[b]!] as [Pair, Pair],
          signature = JSON.stringify(inputs.map((p) => p.id));
        if (signature === lane.lastCandidate) continue;
        lane.lastCandidate = signature;
        if (counters.ticketsUsed >= r.decisionTickets.length)
          throw new Limit('decision-ticket-exhausted');
        const ticket = r.decisionTickets[counters.ticketsUsed++]!;
        if (ticket < r.attemptNumerator) {
          lane.active = { stage: 'background', slots: [a, b], inputs };
          counters.backgroundStarts++;
          log(
            'background-start',
            i,
            inputs.map((p) => p.id),
          );
        } else
          log(
            'background-declined',
            i,
            inputs.map((p) => p.id),
          );
      }
    }
    const candidate = (i: number) => {
      const lane = lanes[i]!,
        star = lane.star;
      if (lane.active !== null || star === null || !eligible(lane.g) || !eligible(lane.b[star]!))
        return null;
      return JSON.stringify([lane.g.id, lane.b[star].id]);
    };
    for (let i = queue.length - 1; i >= 0; i--) {
      spend();
      const q = queue[i]!;
      if (candidate(q.lane) !== q.signature) queue.splice(i, 1);
    }
    for (let i = 0; i < m; i++) {
      spend();
      const signature = candidate(i);
      if (signature !== null && !queue.some((q) => q.lane === i))
        queue.push({ lane: i, signature });
    }
    while (queue.length > 0 && finalActive() < cap) {
      spend();
      const q = queue.shift()!,
        lane = lanes[q.lane]!;
      if (candidate(q.lane) !== q.signature) continue;
      const star = lane.star!,
        inputs = [lane.g!, lane.b[star]!] as [Pair, Pair];
      lane.active = { stage: 'final', slot: star, inputs };
      counters.finalStarts++;
      log(
        'final-start',
        q.lane,
        inputs.map((p) => p.id),
      );
    }
  }
  try {
    for (const event of r.events) {
      spend();
      if (!int(event.tick, tick, 1_000_000_000)) throw new RangeError('Unordered staged event');
      tick = event.tick;
      expire();
      if (event.kind === 'arrival') {
        if (!int(event.lane, 0, m - 1) || !int(event.slot, 0, n - 1))
          throw new RangeError('Invalid arrival lane/slot');
        const lane = lanes[event.lane]!;
        if (lane.b[event.slot] !== null || reservedB(lane, event.slot))
          throw new RangeError('Arrival overwrites occupied Bell memory');
        lane.b[event.slot] = introduce(event.pair);
        log('arrival', event.lane, [event.pair.id]);
      } else if (event.kind === 'consume') {
        promote();
        if (!event.requestId || requestIds.has(event.requestId))
          throw new RangeError('Duplicate service request');
        requestIds.add(event.requestId);
        let chosen: number | null = null;
        for (let i = 0; i < m; i++) {
          spend();
          const j = (cursor + i) % m;
          if (serviceAvailable(lanes[j]!)) {
            chosen = j;
            break;
          }
        }
        if (chosen === null) {
          counters.unserved++;
          log('unserved', null);
        } else {
          const lane = lanes[chosen]!,
            id = lane.g!.id;
          lane.g = null;
          cursor = (chosen + 1) % m;
          counters.consumed++;
          log('consume', chosen, [id]);
        }
      } else if (event.kind === 'complete') {
        if (!int(event.lane, 0, m - 1)) throw new RangeError('Invalid completion lane');
        const lane = lanes[event.lane]!,
          active = lane.active;
        if (active === null) throw new RangeError('Completion without active purification');
        const rawSuccess: unknown = event.success;
        if (typeof rawSuccess !== 'boolean' || event.success !== (event.output !== undefined))
          throw new RangeError('Invalid purification outcome');
        if (event.success && active.inputs.some((p) => !eligible(p)))
          throw new RangeError('Successful completion uses expired input pair');
        const output = event.output === undefined ? null : introduce(event.output);
        if (active.stage === 'background') {
          const [a, b] = active.slots;
          lane.b[a] = output;
          lane.b[b] = null;
          lane.star = output === null ? null : a;
        } else {
          lane.g = output;
          lane.b[active.slot] = null;
          lane.star = null;
        }
        lane.active = null;
        log(
          active.stage + (event.success ? '-success' : '-failure'),
          event.lane,
          active.inputs.map((p) => p.id),
        );
      } else {
        const kind: unknown = event.kind;
        if (kind !== 'scan') throw new RangeError('Unknown staged event');
      }
      scan();
      log('snapshot', null);
    }
    return {
      status: 'replayed' as const,
      work,
      counters,
      trace,
      finalLanes: lanes,
      waitingFinalLanes: queue.map((q) => q.lane),
      scope: 'declared-event-replay-no-entanglement-fidelity-or-hardware-claim' as const,
    };
  } catch (e) {
    if (!(e instanceof Limit)) throw e;
    return {
      status: 'incomplete' as const,
      reason: e.message,
      work,
      counters,
      trace,
      finalLanes: null,
      waitingFinalLanes: null,
    };
  }
}
