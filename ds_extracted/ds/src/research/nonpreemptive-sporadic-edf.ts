import {
  certifySporadicDecoderEdf,
  type SporadicDecoderEdfRequest,
} from './sporadic-decoder-edf.js';

/** A sufficient nonpreemptive EDF admission test for independent sporadic
 * jobs under declared worst-case execution times. A lower-urgency job
 * can block at most once per busy interval; charging its entire execution
 * is conservative. Failure of the blocking bound is not infeasibility. */
export function certifyNonpreemptiveSporadicDecoderEdf(r: SporadicDecoderEdfRequest) {
  const preemptive = certifySporadicDecoderEdf(r);
  const common = {
    preemptive,
    scope: 'sufficient-single-server-nonpreemptive-sporadic-edf-no-overhead' as const,
  };
  if (preemptive.status !== 'certified-all-sporadic-arrivals')
    return {
      ...common,
      status: 'preemptive-prerequisite-not-certified' as const,
      checkedBlockingEvents: 0,
      witness: null,
    };
  const rows = r.contexts.map((c) => ({
    id: c.id,
    t: BigInt(c.minimumInterarrivalTicks),
    d: BigInt(c.relativeDeadlineTicks),
    s: BigInt(c.serviceTicks),
  }));
  const maxDeadline = rows.reduce((m, c) => (c.d > m ? c.d : m), 0n);
  // Beyond max D there cannot be any lower-urgency carry-in blocking
  // under this busy-interval argument; the preemptible proof suffices.
  const horizon = maxDeadline - 1n;
  const count = rows.reduce((v, c) => v + (horizon < c.d ? 0n : 1n + (horizon - c.d) / c.t), 0n);
  const work = count * BigInt(2 * rows.length + 1);
  if (
    count > 0n &&
    (horizon > BigInt(r.maxHorizonTicks) ||
      count + BigInt(preemptive.requiredCriticalEvents) > BigInt(r.maxCriticalEvents) ||
      work + BigInt(preemptive.requiredWork) > BigInt(r.maxWork))
  )
    return {
      ...common,
      status: 'blocking-budget-exhausted' as const,
      checkedBlockingEvents: 0,
      blockingHorizon: horizon.toString(),
      requiredBlockingEvents: count.toString(),
      requiredBlockingWork: work.toString(),
      witness: null,
    };
  const points = new Set<bigint>();
  for (const c of rows) for (let t = c.d; t <= horizon; t += c.t) points.add(t);
  let checked = 0;
  for (const t of [...points].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
    checked++;
    let demand = 0n,
      blocking = 0n,
      blocker: string | null = null;
    for (const c of rows) {
      if (t >= c.d) demand += (1n + (t - c.d) / c.t) * c.s;
      else if (c.s > blocking) {
        blocking = c.s;
        blocker = c.id;
      }
    }
    if (demand + blocking > t)
      return {
        ...common,
        status: 'blocking-bound-not-certified' as const,
        checkedBlockingEvents: checked,
        blockingHorizon: horizon.toString(),
        requiredBlockingEvents: count.toString(),
        requiredBlockingWork: work.toString(),
        witness: {
          intervalTicks: t.toString(),
          demandTicks: demand.toString(),
          blockingTicks: blocking.toString(),
          blockingContextId: blocker,
        },
      };
  }
  return {
    ...common,
    status: 'sufficient-nonpreemptive-admission' as const,
    checkedBlockingEvents: checked,
    blockingHorizon: horizon.toString(),
    requiredBlockingEvents: count.toString(),
    requiredBlockingWork: work.toString(),
    witness: null,
  };
}
