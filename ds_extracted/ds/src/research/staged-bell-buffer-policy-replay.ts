import type {
  StagedBellBufferRequest,
  StagedBellLaneState,
  replayStagedBellBuffer,
} from './staged-bell-buffer-policy.js';
export type StagedBellBufferReport = ReturnType<typeof replayStagedBellBuffer>;
type Pair = NonNullable<StagedBellLaneState['g']>;
/** Independently reconstruct original staged buffer policy using a map
 * for insertion-ordered final admissions and explicit event boundaries.
 * Verify the entire transition/snapshot trace, work and final reservation
 * state; incomplete source traces never establish complete guarantees. */
export function verifyStagedBellBufferPolicy(
  r: StagedBellBufferRequest,
  e: StagedBellBufferReport,
) {
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (e.status !== 'replayed') return { status: 'producer-withheld' as const, certificate: null };
  try {
    const m = r.lanes,
      n = r.backgroundSlots,
      cap = r.finalAdmissionLimit,
      int = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi;
    if (
      !int(m, 2, 128) ||
      !int(n, 2, 32) ||
      !int(cap, 1, m - 1) ||
      !int(r.attemptDenominator, 1, 1000000) ||
      !int(r.attemptNumerator, 0, r.attemptDenominator) ||
      !int(r.events.length, 0, 20000) ||
      !int(r.maxWork, 1, 2000000) ||
      r.decisionTickets.length > 20000 ||
      r.decisionTickets.some((t) => !int(t, 0, r.attemptDenominator - 1))
    )
      return mismatch('Invalid original staged Bell trace bounds');
    const lanes: StagedBellLaneState[] = Array.from({ length: m }, () => ({
      g: null,
      b: Array<Pair | null>(n).fill(null),
      star: null,
      active: null,
      lastCandidate: null,
    }));
    const ids = new Set<string>(),
      requests = new Set<string>(),
      queue = new Map<number, string>();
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
    const trace: typeof e.trace = [];
    let tick = 0,
      work = 0,
      cursor = 0;
    const spend = (units = 1) => {
      work += units;
      if (work > r.maxWork) throw new Error('Original staged Bell work cap exceeded');
    };
    const eligible = (x: Pair | null | undefined): x is Pair =>
      x !== null && x !== undefined && x.expiresAt > tick;
    const reserved = (lane: StagedBellLaneState, slot: number) =>
      lane.active?.stage === 'background'
        ? lane.active.slots.includes(slot)
        : lane.active?.stage === 'final' && lane.active.slot === slot;
    const activeCount = () => lanes.reduce((s, x) => s + (x.active?.stage === 'final' ? 1 : 0), 0);
    const canServe = (lane: StagedBellLaneState) =>
      lane.active?.stage !== 'final' && eligible(lane.g);
    const log = (kind: string, lane: number | null, pairIds: readonly string[] = []) => {
      const finalActive = activeCount();
      if (finalActive > cap) throw new Error('Original final admission cap violated');
      counters.peakFinalActive = Math.max(counters.peakFinalActive, finalActive);
      trace.push({
        tick,
        kind,
        lane,
        pairIds,
        eligibleServiceMemories: lanes.reduce((s, l) => s + (canServe(l) ? 1 : 0), 0),
        unreservedServiceMemories: m - finalActive,
        finalActive,
      });
    };
    const introduce = (pair: Pair) => {
      if (!pair.id || ids.has(pair.id) || !int(pair.expiresAt, tick + 1, 1000000000))
        throw new Error('Reused or invalid original Bell input/output identity');
      ids.add(pair.id);
      return { ...pair };
    };
    const promote = () => {
      spend(m);
      for (let i = 0; i < m; i++) {
        const lane = lanes[i]!;
        if (lane.g !== null || lane.active?.stage === 'final') continue;
        const open = lane.b.flatMap((x, j) => (eligible(x) && !reserved(lane, j) ? [j] : []));
        const slot = open.find((j) => j !== lane.star) ?? open[0];
        if (slot === undefined) continue;
        lane.g = lane.b[slot]!;
        lane.b[slot] = null;
        if (lane.star === slot) lane.star = null;
        counters.promotions++;
        log('promote', i, [lane.g.id]);
      }
    };
    const signature = (i: number) => {
      const lane = lanes[i]!;
      if (
        lane.active !== null ||
        lane.star === null ||
        !eligible(lane.g) ||
        !eligible(lane.b[lane.star])
      )
        return null;
      return JSON.stringify([lane.g.id, lane.b[lane.star]!.id]);
    };
    const scan = () => {
      promote();
      spend(m);
      for (let i = 0; i < m; i++) {
        const lane = lanes[i]!;
        if (lane.active !== null || lane.star !== null || r.attemptNumerator === 0) continue;
        const choices = lane.b.flatMap((x, j) => (eligible(x) ? [j] : []));
        if (choices.length < 2) {
          lane.lastCandidate = null;
          continue;
        }
        const first = choices[0]!,
          second = choices[1]!,
          a = lane.b[first]!,
          b = lane.b[second]!,
          sign = JSON.stringify([a.id, b.id]);
        if (sign === lane.lastCandidate) continue;
        lane.lastCandidate = sign;
        if (counters.ticketsUsed >= r.decisionTickets.length)
          throw new Error('Original declared decision tickets exhausted');
        const ticket = r.decisionTickets[counters.ticketsUsed++]!;
        if (ticket < r.attemptNumerator) {
          lane.active = { stage: 'background', slots: [first, second], inputs: [a, b] };
          counters.backgroundStarts++;
          log('background-start', i, [a.id, b.id]);
        } else log('background-declined', i, [a.id, b.id]);
      }
      spend(queue.size);
      for (const [i, s] of queue) if (signature(i) !== s) queue.delete(i);
      spend(m);
      for (let i = 0; i < m; i++) {
        const s = signature(i);
        if (s !== null && !queue.has(i)) queue.set(i, s);
      }
      while (queue.size && activeCount() < cap) {
        spend();
        const first = queue.entries().next();
        if (first.done) throw new Error('Missing queued final reservation');
        const [i, s] = first.value;
        queue.delete(i);
        if (signature(i) !== s) continue;
        const lane = lanes[i]!,
          slot = lane.star!,
          a = lane.g!,
          b = lane.b[slot]!;
        lane.active = { stage: 'final', slot, inputs: [a, b] };
        counters.finalStarts++;
        log('final-start', i, [a.id, b.id]);
      }
    };
    for (const event of r.events) {
      spend();
      if (!int(event.tick, tick, 1000000000))
        throw new Error('Unordered original staged Bell event');
      tick = event.tick;
      spend(m * (n + 1));
      for (const lane of lanes) {
        if (lane.g !== null && !eligible(lane.g) && lane.active?.stage !== 'final') {
          lane.g = null;
          counters.expired++;
        }
        for (let j = 0; j < n; j++)
          if (lane.b[j] !== null && !eligible(lane.b[j]) && !reserved(lane, j)) {
            lane.b[j] = null;
            counters.expired++;
            if (lane.star === j) lane.star = null;
          }
      }
      if (event.kind === 'arrival') {
        if (!int(event.lane, 0, m - 1) || !int(event.slot, 0, n - 1))
          throw new Error('Original arrival lane/slot invalid');
        const lane = lanes[event.lane]!;
        if (lane.b[event.slot] !== null || reserved(lane, event.slot))
          throw new Error('Original arrival overwrites occupied slot');
        lane.b[event.slot] = introduce(event.pair);
        log('arrival', event.lane, [event.pair.id]);
      } else if (event.kind === 'consume') {
        promote();
        if (!event.requestId || requests.has(event.requestId))
          throw new Error('Original duplicate service request');
        requests.add(event.requestId);
        let found = -1;
        for (let j = 0; j < m; j++) {
          spend();
          const index = (cursor + j) % m;
          if (canServe(lanes[index]!)) {
            found = index;
            break;
          }
        }
        if (found < 0) {
          counters.unserved++;
          log('unserved', null);
        } else {
          const lane = lanes[found]!,
            pair = lane.g!;
          lane.g = null;
          cursor = (found + 1) % m;
          counters.consumed++;
          log('consume', found, [pair.id]);
        }
      } else if (event.kind === 'complete') {
        if (!int(event.lane, 0, m - 1)) throw new Error('Invalid original completion lane');
        const lane = lanes[event.lane]!,
          active = lane.active;
        if (
          !active ||
          typeof event.success !== 'boolean' ||
          event.success !== (event.output !== undefined)
        )
          throw new Error('Original completion without valid reservation/outcome');
        if (event.success && active.inputs.some((x) => !eligible(x)))
          throw new Error('Original successful purification uses expired input');
        const output = event.output === undefined ? null : introduce(event.output);
        if (active.stage === 'background') {
          lane.b[active.slots[0]] = output;
          lane.b[active.slots[1]] = null;
          lane.star = output === null ? null : active.slots[0];
        } else {
          lane.g = output;
          lane.b[active.slot] = null;
          lane.star = null;
        }
        lane.active = null;
        log(
          active.stage + (event.success ? '-success' : '-failure'),
          event.lane,
          active.inputs.map((x) => x.id),
        );
      } else if (!Object.is(event.kind, 'scan')) throw new Error('Unknown original staged event');
      scan();
      log('snapshot', null);
    }
    if (
      e.work !== work ||
      JSON.stringify(e.counters) !== JSON.stringify(counters) ||
      JSON.stringify(e.trace) !== JSON.stringify(trace) ||
      JSON.stringify(e.finalLanes) !== JSON.stringify(lanes) ||
      JSON.stringify(e.waitingFinalLanes) !== JSON.stringify([...queue.keys()]) ||
      !Object.is(e.scope, 'declared-event-replay-no-entanglement-fidelity-or-hardware-claim')
    )
      return mismatch('Independent full staged Bell reservation/service trace differs');
    return {
      status: 'verified-staged-bell-buffer-policy' as const,
      certificate: { work, counters, hardwareExecuted: false as const },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
