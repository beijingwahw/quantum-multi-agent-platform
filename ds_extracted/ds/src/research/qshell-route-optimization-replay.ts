import { evaluateQShellReservations, type QShellContext } from './qshell-reservation-admission.js';
import type {
  optimizeQShellRoutes,
  QShellRouteOptimizationRequest,
} from './qshell-route-optimization.js';
export type QShellRouteOptimizationReport = ReturnType<typeof optimizeQShellRoutes>;

/** Independent mixed-radix full population replay, without branch pruning.
 * The existing reservation evaluator validates declared model syntax and
 * canonical evidence; admission and objective of each complete population
 * leaf are recomputed directly using resource occupancy and integer ticks. */
export function verifyQShellRouteOptimization(
  input: QShellRouteOptimizationRequest,
  claimed: QShellRouteOptimizationReport,
  maximumReplayLeaves: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  const { contexts, maxEvaluations, ...base } = r;
  const safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(contexts.length, 1, 10) ||
    !safe(r.devices.length, 1, 32) ||
    !safe(r.services.length, 1, 32) ||
    !safe(maxEvaluations, 1, 20000) ||
    !safe(maximumReplayLeaves, 1, 20000) ||
    contexts.some((c) => !safe(c.candidates.length, 1, 16))
  )
    throw new RangeError('Invalid bounded QShell route replay');
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (p.status === 'budget-exhausted')
    return { status: 'producer-withheld' as const, certificate: null };
  const initial = evaluateQShellReservations({ ...base, contexts: [] });
  if (!initial.admitted)
    return p.status === 'loaded-devices-infeasible' && Object.is(p.best, null)
      ? {
          status: 'verified-loaded-devices-infeasible' as const,
          certificate: { completeLeaves: 0 },
        }
      : mismatch('loaded device feasibility differs');
  const ids = new Set<string>();
  for (const c of contexts) {
    if (ids.has(c.context.id)) throw new RangeError('Duplicate mandatory QShell context');
    ids.add(c.context.id);
    for (const route of c.candidates)
      evaluateQShellReservations({ ...base, contexts: [{ ...c.context, route }] });
  }
  const size = contexts.reduce((a, c) => a * c.candidates.length, 1);
  if (size > maximumReplayLeaves)
    return { status: 'independent-qshell-route-replay-work-withheld' as const, certificate: null };
  const services = new Map(r.services.map((s) => [s.id, s]));
  type Score = { slack: bigint; sum: bigint };
  function score(cs: readonly QShellContext[]): Score | null {
    const occupancy = new Map<string, bigint>();
    for (const c of cs)
      for (const id of [
        c.route.primaryServiceId,
        ...(c.route.fallback ? [c.route.fallback.serviceId] : []),
      ])
        occupancy.set(id, (occupancy.get(id) ?? 0n) + 1n);
    let min: bigint | null = null,
      total = 0n;
    for (const c of cs) {
      const f = c.route.fallback;
      const routes = [
        {
          id: c.route.primaryServiceId,
          inside: c.route.routeInTicks,
          outside: c.route.routeOutTicks,
          activation: 0,
        },
        ...(f
          ? [
              {
                id: f.serviceId,
                inside: f.routeInTicks,
                outside: f.routeOutTicks,
                activation: f.activationCutoffTicks,
              },
            ]
          : []),
      ];
      let worst = 0n;
      for (const route of routes) {
        const s = services.get(route.id)!,
          count = occupancy.get(route.id)!;
        if (
          s.code !== c.code ||
          s.distance !== c.distance ||
          !c.allowedFamilies.includes(s.family) ||
          s.syndromeSchema !== c.syndromeSchema ||
          s.correctionSchema !== c.correctionSchema ||
          c.payloadBits > s.maxPayloadBits ||
          ![c.sourceEndpoint, c.correctionEndpoint].every((ep) =>
            s.reachableEndpoints.includes(ep),
          ) ||
          s.readyTick > c.firstRecordTick ||
          count > BigInt(s.maxContexts) ||
          count > BigInt(s.maxQueueRecords) ||
          (count > 1n && s.contextIsolation === 'exclusive')
        )
          return null;
        const cycle = count * BigInt(s.serviceTicks),
          latency = BigInt(route.activation) + BigInt(route.inside) + cycle + BigInt(route.outside);
        if (
          cycle > BigInt(c.minServiceArrivalGapTicks) ||
          latency >= BigInt(c.decodingDeadlineTicks)
        )
          return null;
        if (latency > worst) worst = latency;
      }
      const slack = BigInt(c.decodingDeadlineTicks) - worst;
      min = min === null || slack < min ? slack : min;
      total += worst;
    }
    return min === null ? null : { slack: min, sum: total };
  }
  const singletonImpossible = contexts.some((x) =>
    x.candidates.every((route) => score([{ ...x.context, route }]) === null),
  );
  if (singletonImpossible)
    return p.status === 'mandatory-context-infeasible' && Object.is(p.best, null)
      ? {
          status: 'verified-mandatory-context-infeasible' as const,
          certificate: { completeLeaves: 0 },
        }
      : mismatch('mandatory singleton feasibility differs');
  let best: { indices: number[]; score: Score } | null = null,
    feasibleLeaves = 0;
  for (let i = 0; i < size; i++) {
    let rem = i;
    const indices = new Array<number>(contexts.length);
    for (let c = contexts.length - 1; c >= 0; c--) {
      const radix = contexts[c]!.candidates.length;
      indices[c] = rem % radix;
      rem = Math.floor(rem / radix);
    }
    const cs = contexts.map((x, j) => ({ ...x.context, route: x.candidates[indices[j]!]! }));
    const s = score(cs);
    if (!s) continue;
    feasibleLeaves++;
    if (
      best === null ||
      s.slack > best.score.slack ||
      (s.slack === best.score.slack && s.sum < best.score.sum)
    )
      best = { indices, score: s };
  }
  if (best === null)
    return p.status === 'all-contexts-infeasible' && Object.is(p.best, null)
      ? {
          status: 'verified-all-contexts-infeasible' as const,
          certificate: { completeLeaves: size, feasibleLeaves },
        }
      : mismatch('complete route population feasibility differs');
  const canonical = evaluateQShellReservations({
    ...base,
    contexts: contexts.map((x, j) => ({ ...x.context, route: x.candidates[best.indices[j]!]! })),
  });
  if (
    p.status !== 'optimal' ||
    !p.best ||
    !canonical.admitted ||
    JSON.stringify(p.best.candidateIndices) !== JSON.stringify(best.indices) ||
    p.best.minimumSlackTicks !== String(best.score.slack) ||
    p.best.sumWorstRouteLatencyTicks !== String(best.score.sum) ||
    JSON.stringify(p.best.report) !== JSON.stringify(canonical)
  )
    return mismatch('complete route optimum or canonical evidence differs');
  return {
    status: 'verified-optimal-qshell-route' as const,
    certificate: {
      completeLeaves: size,
      feasibleLeaves,
      candidateIndices: best.indices,
      minimumSlackTicks: String(best.score.slack),
      sumWorstRouteLatencyTicks: String(best.score.sum),
      hardwareExecuted: false as const,
    },
  };
}
