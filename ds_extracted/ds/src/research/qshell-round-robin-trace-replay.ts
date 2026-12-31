import { evaluateQShellReservations } from './qshell-reservation-admission.js';
import type {
  QShellRoundRobinTraceRequest,
  replayQShellRoundRobinTrace,
} from './qshell-round-robin-trace.js';
export type QShellRoundRobinTraceReport = ReturnType<typeof replayQShellRoundRobinTrace>;
/** Independently scan the remaining job population at every dispatch instead
 * of trusting the producer's per-context FIFO queues. Only a complete
 * violation-free trace can receive an executable-planning certificate. */
export function verifyQShellRoundRobinTrace(
  input: QShellRoundRobinTraceRequest,
  claimed: QShellRoundRobinTraceReport,
  maximumReplayWork: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  const safe = (n: number, l: number, h: number) => Number.isSafeInteger(n) && n >= l && n <= h;
  if (
    !safe(maximumReplayWork, 1, 20000000) ||
    !safe(r.maxWork, 1, 2000000) ||
    r.records.length > 20000
  )
    throw new RangeError('Invalid bounded QShell independent trace work');
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (p.status !== 'trace-verified')
    return { status: 'producer-withheld' as const, certificate: null };
  const reservation = evaluateQShellReservations(r.reservation);
  if (
    !reservation.admitted ||
    JSON.stringify(reservation) !== JSON.stringify(p.reservation) ||
    !safe(p.work, 0, r.maxWork) ||
    !Object.is(p.scope, 'declared-round-robin-service-timing-and-identity-not-real-decoding') ||
    p.violations.length !== 0 ||
    p.records.length !== r.records.length
  )
    return mismatch('reservation or complete trace population differs');
  const byContext = new Map(r.reservation.contexts.map((c) => [c.id, c]));
  const byService = new Map(r.reservation.services.map((s) => [s.id, s]));
  const ids = new Set<string>();
  const plus = (...xs: number[]) => {
    const n = xs.reduce((a, b) => a + b, 0);
    if (!safe(n, 0, Number.MAX_SAFE_INTEGER))
      throw new RangeError('Independent QShell tick overflow');
    return n;
  };
  const jobs = r.records.map((rec) => {
    const c = byContext.get(rec.contextId);
    if (
      !rec.id ||
      ids.has(rec.id) ||
      !c ||
      !safe(rec.sequence, 0, Number.MAX_SAFE_INTEGER) ||
      !safe(rec.releaseTick, c.firstRecordTick, Number.MAX_SAFE_INTEGER) ||
      !safe(rec.activationTicks, 0, Number.MAX_SAFE_INTEGER) ||
      !['primary', 'fallback'].includes(rec.route) ||
      rec.syndromeSchema !== c.syndromeSchema ||
      rec.payloadBits !== c.payloadBits
    )
      throw new RangeError('Invalid independent QShell record identity');
    ids.add(rec.id);
    const f = rec.route === 'fallback' ? c.route.fallback : undefined;
    if (
      rec.route === 'fallback'
        ? !f || rec.activationTicks > f.activationCutoffTicks
        : rec.activationTicks !== 0
    )
      throw new RangeError('Invalid independent QShell fallback');
    const serviceId = f?.serviceId ?? c.route.primaryServiceId;
    if (rec.serviceImageDigest !== byService.get(serviceId)!.imageDigest)
      throw new RangeError('Independent QShell service image mismatch');
    return {
      rec,
      c,
      serviceId,
      arrival: plus(rec.releaseTick, rec.activationTicks, f?.routeInTicks ?? c.route.routeInTicks),
      out: f?.routeOutTicks ?? c.route.routeOutTicks,
      deadline: plus(rec.releaseTick, c.decodingDeadlineTicks),
    };
  });
  type Row = NonNullable<QShellRoundRobinTraceReport['records']>[number];
  const rows: Row[] = [];
  let work = 0;
  const spend = (n: number) => {
    work += n;
    return work <= maximumReplayWork;
  };
  const withheld = () => ({
    status: 'independent-qshell-trace-replay-work-withheld' as const,
    certificate: null,
  });
  for (const service of r.reservation.services) {
    let remaining = jobs.filter((j) => j.serviceId === service.id);
    if (!spend(jobs.length)) return withheld();
    if (!remaining.length) continue;
    const order = r.reservation.contexts
      .filter(
        (c) =>
          c.route.primaryServiceId === service.id || c.route.fallback?.serviceId === service.id,
      )
      .map((c) => c.id);
    const ordinal = new Map(order.map((id, i) => [id, i]));
    let cursor = 0,
      t = service.readyTick;
    while (remaining.length) {
      if (!spend(remaining.length * 4 + order.length)) return withheld();
      const earliest = remaining.reduce((a, b) => Math.min(a, b.arrival), Number.MAX_SAFE_INTEGER);
      t = Math.max(t, earliest);
      const ready = remaining.filter((j) => j.arrival <= t);
      if (ready.length > service.maxQueueRecords)
        return mismatch('independent queue capacity violation');
      const rank = (j: (typeof ready)[number]) =>
        (ordinal.get(j.rec.contextId)! - cursor + order.length) % order.length;
      const compare = (a: (typeof ready)[number], b: (typeof ready)[number]) =>
        rank(a) - rank(b) ||
        a.arrival - b.arrival ||
        a.rec.sequence - b.rec.sequence ||
        a.rec.id.localeCompare(b.rec.id);
      const job = ready.reduce((best, j) => (compare(j, best) < 0 ? j : best));
      cursor = (ordinal.get(job.rec.contextId)! + 1) % order.length;
      const start = t,
        finish = plus(start, service.serviceTicks),
        correction = plus(finish, job.out);
      if (correction >= job.deadline) return mismatch('independent strict deadline violation');
      rows.push({
        id: job.rec.id,
        contextId: job.rec.contextId,
        sequence: job.rec.sequence,
        serviceId: service.id,
        arrivalTick: job.arrival,
        startTick: start,
        finishTick: finish,
        correctionReadyTick: correction,
        deadlineTick: job.deadline,
        queueWaitTicks: start - job.arrival,
      });
      remaining = remaining.filter((j) => j.rec.id !== job.rec.id);
      t = finish;
    }
  }
  const byId = new Map(rows.map((x) => [x.id, x]));
  for (const c of r.reservation.contexts) {
    if (!spend(jobs.length)) return withheld();
    const list = jobs
      .filter((j) => j.rec.contextId === c.id)
      .sort((a, b) => a.rec.releaseTick - b.rec.releaseTick || a.rec.sequence - b.rec.sequence);
    let seq: number | null = null,
      ready: number | null = null;
    const arrivals = new Map<string, number>();
    for (const j of list) {
      if (!spend(1)) return withheld();
      const last = arrivals.get(j.serviceId);
      if (
        (seq !== null && j.rec.sequence !== seq + 1) ||
        (ready !== null && j.rec.releaseTick < ready) ||
        (last !== undefined && j.arrival - last < c.minServiceArrivalGapTicks)
      )
        return mismatch(
          'independent context sequence, outstanding record or arrival gap violation',
        );
      seq = j.rec.sequence;
      ready = byId.get(j.rec.id)!.correctionReadyTick;
      arrivals.set(j.serviceId, j.arrival);
    }
  }
  rows.sort((a, b) => a.arrivalTick - b.arrivalTick || a.id.localeCompare(b.id));
  if (JSON.stringify(rows) !== JSON.stringify(p.records))
    return mismatch('independent deterministic dispatch timeline differs');
  return {
    status: 'independently-verified-qshell-round-robin-trace' as const,
    certificate: { records: rows, work, hardwareExecuted: false as const },
  };
}
