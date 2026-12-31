import {
  evaluateQShellReservations,
  type QShellReservationRequest,
  type QShellContext,
  type QShellRoute,
} from './qshell-reservation-admission.js';
export interface QShellRouteOptimizationRequest extends Omit<QShellReservationRequest, 'contexts'> {
  readonly contexts: ReadonlyArray<{
    readonly context: Omit<QShellContext, 'route'>;
    readonly candidates: readonly QShellRoute[];
  }>;
  readonly maxEvaluations: number;
}
type ReservationReport = ReturnType<typeof evaluateQShellReservations>;
type Score = { minimumSlack: bigint; sumWorst: bigint };
interface Candidate {
  readonly indices: readonly number[];
  readonly report: ReservationReport;
  readonly score: Score;
}
const int = (n: number, lo: number, hi: number) => Number.isSafeInteger(n) && n >= lo && n <= hi;
/** Exact finite co-allocation reference for QShell (arXiv:2612.46409v1).
 * All contexts are mandatory. Choose among declared loaded-route options
 * including real fallback reservation occupancy. Maximize minimum strict
 * deadline slack, then minimize the sum of each context's worst route
 * latency. Partial reservations grow monotonically: adding contexts can
 * never repair a capacity/latency violation or increase minimum slack.
 */
export function optimizeQShellRoutes(r: QShellRouteOptimizationRequest) {
  const n = r.contexts.length;
  if (
    !int(n, 1, 10) ||
    !int(r.devices.length, 1, 32) ||
    !int(r.services.length, 1, 32) ||
    !int(r.maxEvaluations, 1, 20000) ||
    r.contexts.some((x) => !int(x.candidates.length, 1, 16))
  )
    throw new RangeError('Invalid bounded QShell route search');
  const { contexts, maxEvaluations, ...base } = r;
  const ids = new Set<string>();
  let evaluations = 1,
    pruned = 0;
  const state = { exhausted: false };
  const initial = evaluateQShellReservations({ ...base, contexts: [] });
  if (!initial.admitted)
    return { status: 'loaded-devices-infeasible' as const, evaluations, pruned, best: null };
  // Validate every candidate's identity and singleton compatibility upfront.
  // Fully loaded resource accounting stays fixed across search branches.
  const candidates = contexts.map((x) => {
    if (ids.has(x.context.id)) throw new RangeError('Duplicate mandatory QShell context');
    ids.add(x.context.id);
    return x.candidates.flatMap((route, i) => {
      if (evaluations >= maxEvaluations) {
        state.exhausted = true;
        return [];
      }
      evaluations++;
      const report = evaluateQShellReservations({ ...base, contexts: [{ ...x.context, route }] });
      return report.admitted ? [{ index: i, route }] : [];
    });
  });
  if (state.exhausted)
    return { status: 'budget-exhausted' as const, evaluations, pruned, best: null };
  if (candidates.some((x) => x.length === 0))
    return { status: 'mandatory-context-infeasible' as const, evaluations, pruned, best: null };
  const holder: { best: Candidate | null } = { best: null };
  function score(report: ReservationReport): Score {
    let minimumSlack: bigint | null = null,
      sumWorst = 0n;
    for (const [i, row] of report.contexts.entries()) {
      const primary = BigInt(row.primary.latencyTicks),
        fallback = row.fallback === null ? 0n : BigInt(row.fallback.latencyTicks),
        worst = primary > fallback ? primary : fallback;
      const slack = BigInt(contexts[i]!.context.decodingDeadlineTicks) - worst;
      minimumSlack = minimumSlack === null || slack < minimumSlack ? slack : minimumSlack;
      sumWorst += worst;
    }
    if (minimumSlack === null || minimumSlack <= 0n)
      throw new Error('Admitted QShell deadline slack invariant');
    return { minimumSlack, sumWorst };
  }
  function visit(i: number, chosen: readonly QShellContext[], indices: readonly number[]): boolean {
    for (const c of candidates[i]!) {
      if (evaluations >= maxEvaluations) return false;
      evaluations++;
      const next = [...chosen, { ...contexts[i]!.context, route: c.route }],
        nextIndices = [...indices, c.index];
      const report = evaluateQShellReservations({ ...base, contexts: next });
      if (!report.admitted) {
        pruned++;
        continue;
      }
      const value = score(report),
        prior = holder.best;
      if (
        prior !== null &&
        (value.minimumSlack < prior.score.minimumSlack ||
          (value.minimumSlack === prior.score.minimumSlack &&
            value.sumWorst >= prior.score.sumWorst))
      ) {
        pruned++;
        continue;
      }
      if (i + 1 === n) {
        holder.best = { indices: nextIndices, report, score: value };
        continue;
      }
      if (!visit(i + 1, next, nextIndices)) return false;
    }
    return true;
  }
  const complete = visit(0, [], []);
  const best =
    holder.best === null
      ? null
      : {
          candidateIndices: holder.best.indices,
          minimumSlackTicks: holder.best.score.minimumSlack.toString(),
          sumWorstRouteLatencyTicks: holder.best.score.sumWorst.toString(),
          report: holder.best.report,
        };
  return {
    status: !complete
      ? ('budget-exhausted' as const)
      : best === null
        ? ('all-contexts-infeasible' as const)
        : ('optimal' as const),
    evaluations,
    pruned,
    best,
    scope: 'declared-loaded-route-options-and-serial-round-robin-reservation-model' as const,
  };
}
