import { verifyStagedBellBufferPolicy } from './staged-bell-buffer-policy-replay.js';
import type {
  StagedBellServiceWindowCensusRequest,
  certifyStagedBellServiceWindowCensus,
} from './staged-bell-service-window-census.js';
export type StagedBellServiceWindowCensusReport = ReturnType<
  typeof certifyStagedBellServiceWindowCensus
>;
/** Reconstruct openings and pair-specific closures independently of the
 * producer's mutable per-lane windows. Replay the staged source trace,
 * then derive each interval from its promotion/final completion and
 * earliest consumption, final reservation, expiry, or horizon. */
export function verifyStagedBellServiceWindowCensus(
  input: StagedBellServiceWindowCensusRequest,
  claimed: StagedBellServiceWindowCensusReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (
    !r.communicationQubit ||
    r.communicationQubit.length > 128 ||
    !Number.isSafeInteger(r.horizonTicks) ||
    r.horizonTicks < 1 ||
    r.horizonTicks > 1000000000 ||
    r.trace.events.some((e) => e.tick > r.horizonTicks)
  )
    throw new RangeError('Invalid bounded staged service window replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    replay = c.underlyingTrace;
  if (!verifyStagedBellBufferPolicy(r.trace, replay).certificate)
    return mismatch('Independent original staged buffer run withheld');
  const expiry = new Map<string, number>(),
    completions = r.trace.events.filter((e) => e.kind === 'complete'),
    closure = new Map<
      string,
      { tick: number; reason: 'final-purification-reservation' | 'consumed'; lane: number }
    >(),
    openings: Array<{ id: string; tick: number; lane: number }> = [];
  for (const e of r.trace.events) {
    if (e.kind === 'arrival') expiry.set(e.pair.id, e.pair.expiresAt);
    else if (e.kind === 'complete' && e.output) expiry.set(e.output.id, e.output.expiresAt);
  }
  let cursor = 0;
  for (const row of replay.trace) {
    if (row.kind === 'promote')
      openings.push({ id: row.pairIds[0]!, tick: row.tick, lane: row.lane! });
    else if (row.kind === 'consume' || row.kind === 'final-start') {
      const id = row.pairIds[0]!;
      if (closure.has(id)) return mismatch('pair has duplicate service closures');
      closure.set(id, {
        tick: row.tick,
        reason: row.kind === 'consume' ? 'consumed' : 'final-purification-reservation',
        lane: row.lane!,
      });
    } else if (
      ['background-success', 'background-failure', 'final-success', 'final-failure'].includes(
        row.kind,
      )
    ) {
      const event = completions[cursor++];
      if (event?.tick !== row.tick || event.lane !== row.lane)
        return mismatch('completion identity differs');
      if (row.kind === 'final-success') {
        if (!event.output) return mismatch('final output missing');
        openings.push({ id: event.output.id, tick: row.tick, lane: event.lane });
      }
    }
  }
  if (cursor !== completions.length) return mismatch('completion census differs');
  const windows = [],
    seen = new Set<string>();
  let zeroDurationReservations = 0;
  for (const o of openings) {
    if (seen.has(o.id)) return mismatch('duplicate opening');
    seen.add(o.id);
    const e = expiry.get(o.id),
      end = closure.get(o.id);
    if (
      e === undefined ||
      e <= o.tick ||
      (end && (end.lane !== o.lane || end.tick < o.tick || end.tick >= e))
    )
      return mismatch('storage or closure identity differs');
    const expiresAt = end
        ? Math.min(e, end.tick + (end.reason === 'consumed' ? 1 : 0), r.horizonTicks + 1)
        : Math.min(e, r.horizonTicks + 1),
      closingReason = end
        ? end.reason
        : e <= r.horizonTicks + 1
          ? 'storage-expiration'
          : 'declared-horizon';
    if (expiresAt === o.tick && closingReason === 'final-purification-reservation') {
      zeroDurationReservations++;
      continue;
    }
    if (expiresAt <= o.tick) return mismatch('nonpositive service window');
    windows.push({
      id: o.id,
      communicationQubit: r.communicationQubit,
      lane: o.lane,
      availableAt: o.tick,
      expiresAt,
      closingReason,
    });
  }
  if ([...closure.keys()].some((id) => !seen.has(id)))
    return mismatch('service closure without opening');
  if (
    !Object.is(p.status, 'certified-staged-Bell-service-window-census') ||
    !Object.is(p.scope, 'declared-staged-Bell-service-window-census') ||
    JSON.stringify([
      c.windows,
      c.zeroDurationReservations,
      c.underlyingTrace,
      c.declaredHorizonTicks,
      c.alternativeConsumeHistoriesEstablished,
      c.hardwareExecuted,
    ]) !== JSON.stringify([windows, zeroDurationReservations, replay, r.horizonTicks, false, false])
  )
    return mismatch('service window census or declared scope differs');
  return {
    status: 'verified-staged-Bell-service-window-census' as const,
    certificate: { windows, zeroDurationReservations, hardwareExecuted: false as const },
  };
}
