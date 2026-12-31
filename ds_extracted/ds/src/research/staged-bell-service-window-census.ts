import {
  replayStagedBellBuffer,
  type StagedBellBufferRequest,
} from './staged-bell-buffer-policy.js';
export interface StagedBellServiceWindowCensusRequest {
  readonly communicationQubit: string;
  readonly trace: StagedBellBufferRequest;
  /** Explicitly assume no additional events after the last declared trace event through this horizon. */
  readonly horizonTicks: number;
}
export interface StagedBellServiceWindow {
  readonly id: string;
  readonly communicationQubit: string;
  readonly lane: number;
  readonly availableAt: number;
  readonly expiresAt: number;
  readonly closingReason:
    'storage-expiration' | 'final-purification-reservation' | 'consumed' | 'declared-horizon';
}
interface Open {
  readonly id: string;
  readonly tick: number;
  readonly expiresAt: number;
  readonly serial: number;
}
/** Enumerate G-service eligibility windows from the declared staged
 * event replay. Integer tick projection includes the actual consumption
 * tick, excludes final reservation, and clips at explicit horizon.
 * Same-tick event ordering is retained through the source trace, not a
 * claim of counterfactual availability under other consumption choices. */
export function certifyStagedBellServiceWindowCensus(input: StagedBellServiceWindowCensusRequest) {
  const r = structuredClone(input),
    scope = 'declared-staged-Bell-service-window-census' as const;
  if (
    !r.communicationQubit ||
    r.communicationQubit.length > 128 ||
    !Number.isSafeInteger(r.horizonTicks) ||
    r.horizonTicks < 1 ||
    r.horizonTicks > 1000000000 ||
    r.trace.events.some((e) => e.tick > r.horizonTicks)
  )
    throw new RangeError('Invalid bounded staged service window census');
  const replay = replayStagedBellBuffer(r.trace);
  if (replay.status !== 'replayed')
    return {
      status: 'staged-Bell-service-window-trace-withheld' as const,
      scope,
      certificate: null,
    };
  const opened = Array<Open | null>(r.trace.lanes).fill(null),
    expiry = new Map<string, number>(),
    completions = r.trace.events.filter((e) => e.kind === 'complete'),
    windows: Array<{ serial: number; window: StagedBellServiceWindow }> = [];
  let serial = 0,
    cursor = 0,
    zeroDurationReservations = 0;
  for (const e of r.trace.events) {
    if (e.kind === 'arrival') expiry.set(e.pair.id, e.pair.expiresAt);
    else if (e.kind === 'complete' && e.output) expiry.set(e.output.id, e.output.expiresAt);
  }
  function close(
    lane: number,
    tick: number,
    reason: StagedBellServiceWindow['closingReason'],
    expected?: string,
  ) {
    const old = opened[lane];
    if (!old || (expected !== undefined && expected !== old.id))
      throw new Error('G service window identity mismatch');
    const end = Math.min(tick, old.expiresAt, r.horizonTicks + 1);
    if (end > old.tick)
      windows.push({
        serial: old.serial,
        window: {
          id: old.id,
          communicationQubit: r.communicationQubit,
          lane,
          availableAt: old.tick,
          expiresAt: end,
          closingReason: reason,
        },
      });
    else if (reason === 'final-purification-reservation' && end === old.tick)
      zeroDurationReservations++;
    else throw new Error('Invalid zero service window');
    opened[lane] = null;
  }
  function open(lane: number, id: string, tick: number) {
    if (opened[lane] !== null) throw new Error('Overlapping G service window');
    const e = expiry.get(id);
    if (e === undefined || e <= tick) throw new Error('Unknown or expired G service pair');
    opened[lane] = { id, tick, expiresAt: e, serial: serial++ };
  }
  for (const row of replay.trace) {
    for (const [lane, o] of opened.entries())
      if (o && o.expiresAt <= row.tick) close(lane, o.expiresAt, 'storage-expiration');
    if (row.kind === 'promote') open(row.lane!, row.pairIds[0]!, row.tick);
    else if (row.kind === 'consume') close(row.lane!, row.tick + 1, 'consumed', row.pairIds[0]);
    else if (row.kind === 'final-start')
      close(row.lane!, row.tick, 'final-purification-reservation', row.pairIds[0]);
    else if (
      ['background-success', 'background-failure', 'final-success', 'final-failure'].includes(
        row.kind,
      )
    ) {
      const e = completions[cursor++];
      if (e?.lane !== row.lane || e.tick !== row.tick)
        throw new Error('G service completion identity mismatch');
      if (row.kind === 'final-success') {
        if (!e.output) throw new Error('Missing final output');
        open(e.lane, e.output.id, row.tick);
      }
    }
  }
  if (cursor !== completions.length) throw new Error('Incomplete staged service completion census');
  for (const [lane, o] of opened.entries())
    if (o)
      close(
        lane,
        Math.min(o.expiresAt, r.horizonTicks + 1),
        o.expiresAt <= r.horizonTicks + 1 ? 'storage-expiration' : 'declared-horizon',
      );
  windows.sort((a, b) => a.serial - b.serial);
  return {
    status: 'certified-staged-Bell-service-window-census' as const,
    scope,
    certificate: {
      windows: windows.map((x) => x.window),
      zeroDurationReservations,
      underlyingTrace: replay,
      declaredHorizonTicks: r.horizonTicks,
      alternativeConsumeHistoriesEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
