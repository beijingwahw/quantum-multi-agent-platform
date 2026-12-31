import {
  evaluateQShellReservations,
  type QShellReservationRequest,
} from './qshell-reservation-admission.js';
export interface QShellTraceRecord {
  readonly id: string;
  readonly contextId: string;
  readonly sequence: number;
  readonly releaseTick: number;
  readonly route: 'primary' | 'fallback';
  readonly activationTicks: number;
  readonly syndromeSchema: string;
  readonly payloadBits: number;
  readonly serviceImageDigest: string;
}
export interface QShellRoundRobinTraceRequest {
  readonly reservation: QShellReservationRequest;
  readonly records: readonly QShellTraceRecord[];
  readonly maxWork: number;
}
const nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0;
function plus(...values: number[]) {
  const result = values.reduce((a, b) => a + b, 0);
  if (!nonneg(result)) throw new RangeError('Trace tick overflow');
  return result;
}
class Limit extends Error {}
/** Finite event replay of the declared QShell loaded-service contract
 * (arXiv:2612.46409v1). The deterministic cyclic service order skips
 * inactive contexts. Arrival gap, strict deadline, image identity and one
 * outstanding record are verified per actual trace; no decoder execution.
 */
export function replayQShellRoundRobinTrace(r: QShellRoundRobinTraceRequest) {
  if (
    !Number.isSafeInteger(r.maxWork) ||
    r.maxWork < 1 ||
    r.maxWork > 2_000_000 ||
    r.records.length > 20000
  )
    throw new RangeError('Invalid bounded QShell trace size');
  const reservation = evaluateQShellReservations(r.reservation);
  if (!reservation.admitted)
    return {
      status: 'reservation-refused' as const,
      reservation,
      work: 0,
      records: null,
      violations: null,
    };
  const contexts = new Map(r.reservation.contexts.map((c) => [c.id, c])),
    services = new Map(r.reservation.services.map((s) => [s.id, s]));
  type Job = {
    record: QShellTraceRecord;
    arrival: number;
    serviceId: string;
    routeOut: number;
    deadline: number;
  };
  const byService = new Map<string, Job[]>(),
    byContext = new Map<string, Job[]>(),
    ids = new Set<string>();
  const violations: Array<{ recordId: string; reason: string }> = [];
  let work = 0;
  const spend = () => {
    if (work >= r.maxWork) throw new Limit();
    work++;
  };
  try {
    for (const record of r.records) {
      spend();
      const c = contexts.get(record.contextId),
        route: unknown = record.route;
      if (
        !record.id ||
        ids.has(record.id) ||
        c === undefined ||
        !nonneg(record.sequence) ||
        !nonneg(record.releaseTick) ||
        record.releaseTick < c.firstRecordTick ||
        !nonneg(record.activationTicks) ||
        (route !== 'primary' && route !== 'fallback') ||
        record.syndromeSchema !== c.syndromeSchema ||
        record.payloadBits !== c.payloadBits
      )
        throw new RangeError('Invalid QShell syndrome record identity');
      ids.add(record.id);
      const fallback = record.route === 'fallback' ? c.route.fallback : undefined;
      if (
        record.route === 'fallback'
          ? fallback === undefined || record.activationTicks > fallback.activationCutoffTicks
          : record.activationTicks !== 0
      )
        throw new RangeError('Undeclared QShell fallback activation');
      const serviceId = fallback?.serviceId ?? c.route.primaryServiceId,
        service = services.get(serviceId)!;
      if (record.serviceImageDigest !== service.imageDigest)
        throw new RangeError('QShell service image identity mismatch');
      const arrival = plus(
          record.releaseTick,
          record.activationTicks,
          fallback?.routeInTicks ?? c.route.routeInTicks,
        ),
        job = {
          record,
          arrival,
          serviceId,
          routeOut: fallback?.routeOutTicks ?? c.route.routeOutTicks,
          deadline: plus(record.releaseTick, c.decodingDeadlineTicks),
        };
      const jobs = byService.get(serviceId) ?? [];
      jobs.push(job);
      byService.set(serviceId, jobs);
      const records = byContext.get(c.id) ?? [];
      records.push(job);
      byContext.set(c.id, records);
    }
    const output: Array<{
      id: string;
      contextId: string;
      sequence: number;
      serviceId: string;
      arrivalTick: number;
      startTick: number;
      finishTick: number;
      correctionReadyTick: number;
      deadlineTick: number;
      queueWaitTicks: number;
    }> = [];
    for (const [serviceId, jobs] of byService) {
      const service = services.get(serviceId)!,
        order = r.reservation.contexts
          .filter(
            (c) =>
              c.route.primaryServiceId === serviceId || c.route.fallback?.serviceId === serviceId,
          )
          .map((c) => c.id);
      const queues = new Map(order.map((id) => [id, { jobs: [] as Job[], head: 0 }]));
      jobs.sort(
        (a, b) =>
          a.arrival - b.arrival ||
          a.record.sequence - b.record.sequence ||
          a.record.id.localeCompare(b.record.id),
      );
      let at = 0,
        pending = 0,
        completed = 0,
        cursor = 0,
        t = service.readyTick;
      while (completed < jobs.length) {
        spend();
        if (pending === 0 && at < jobs.length) t = Math.max(t, jobs[at]!.arrival);
        while (at < jobs.length && jobs[at]!.arrival <= t) {
          spend();
          const job = jobs[at++]!;
          queues.get(job.record.contextId)!.jobs.push(job);
          pending++;
          if (pending > service.maxQueueRecords)
            violations.push({ recordId: job.record.id, reason: 'queue-capacity' });
        }
        let picked: number | null = null;
        for (let j = 0; j < order.length; j++) {
          spend();
          const i = (cursor + j) % order.length,
            q = queues.get(order[i]!)!;
          if (q.head < q.jobs.length) {
            picked = i;
            break;
          }
        }
        if (picked === null) throw new Error('Missing QShell ready record');
        const q = queues.get(order[picked]!)!,
          job = q.jobs[q.head++]!,
          start = t,
          finish = plus(start, service.serviceTicks),
          correction = plus(finish, job.routeOut);
        pending--;
        completed++;
        cursor = (picked + 1) % order.length;
        t = finish;
        if (correction >= job.deadline)
          violations.push({ recordId: job.record.id, reason: 'strict-deadline' });
        output.push({
          id: job.record.id,
          contextId: job.record.contextId,
          sequence: job.record.sequence,
          serviceId,
          arrivalTick: job.arrival,
          startTick: start,
          finishTick: finish,
          correctionReadyTick: correction,
          deadlineTick: job.deadline,
          queueWaitTicks: start - job.arrival,
        });
      }
    }
    const byId = new Map(output.map((x) => [x.id, x]));
    for (const [context, jobs] of byContext) {
      const c = contexts.get(context)!,
        lastByService = new Map<string, number>();
      jobs.sort(
        (a, b) =>
          a.record.releaseTick - b.record.releaseTick || a.record.sequence - b.record.sequence,
      );
      let lastSequence: number | null = null,
        lastReady: number | null = null;
      for (const job of jobs) {
        spend();
        const rec = job.record,
          lastArrival = lastByService.get(job.serviceId);
        if (lastSequence !== null && rec.sequence !== lastSequence + 1)
          violations.push({ recordId: rec.id, reason: 'sequence-gap-or-reorder' });
        if (lastReady !== null && rec.releaseTick < lastReady)
          violations.push({ recordId: rec.id, reason: 'multiple-outstanding-records' });
        if (lastArrival !== undefined && job.arrival - lastArrival < c.minServiceArrivalGapTicks)
          violations.push({ recordId: rec.id, reason: 'minimum-service-arrival-gap' });
        lastSequence = rec.sequence;
        lastReady = byId.get(rec.id)!.correctionReadyTick;
        lastByService.set(job.serviceId, job.arrival);
      }
    }
    output.sort((a, b) => a.arrivalTick - b.arrivalTick || a.id.localeCompare(b.id));
    return {
      status: violations.length === 0 ? ('trace-verified' as const) : ('trace-violated' as const),
      reservation,
      work,
      records: output,
      violations,
      scope: 'declared-round-robin-service-timing-and-identity-not-real-decoding' as const,
    };
  } catch (e) {
    if (!(e instanceof Limit)) throw e;
    return {
      status: 'work-budget-exhausted' as const,
      reservation,
      work,
      records: null,
      violations: null,
    };
  }
}
