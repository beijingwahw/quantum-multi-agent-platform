import {
  evaluateQShellReservations,
  type QShellReservationRequest,
} from './qshell-reservation-admission.js';
export interface QShellPhaseRouteMenuRequest {
  readonly phases: ReadonlyArray<{
    readonly id: string;
    readonly variants: readonly QShellReservationRequest[];
  }>;
  /** Explicit interphase setup ticks; null means unavailable transition.
   * Setup occurs before next phase, outside per-record relative deadlines. */
  readonly transitionTicks: ReadonlyArray<ReadonlyArray<ReadonlyArray<number | null>>>;
  readonly maximumTotalSetupTicks: number;
  readonly maximumReplayTransitions: number;
}
type Score = { slack: bigint; sum: bigint };
type State = { setup: bigint; sum: bigint; indices: number[] };
const lex = (a: readonly number[], b: readonly number[]) => {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i]! - b[i]!;
  }
  return 0;
};
const compare = (a: State, b: State) =>
  a.setup < b.setup
    ? -1
    : a.setup > b.setup
      ? 1
      : a.sum < b.sum
        ? -1
        : a.sum > b.sum
          ? 1
          : lex(a.indices, b.indices);
/** Finite phase menu, explicitly declared transition costs. Threshold DP
 * maximizes minimum strict deadline slack, then minimizes total phase setup
 * and total worst route latency. No measured FPGA reconfiguration claim. */
export function optimizeQShellPhaseRouteMenu(input: QShellPhaseRouteMenuRequest) {
  const r = structuredClone(input),
    safe = (n: number, l: number, h: number) => Number.isSafeInteger(n) && n >= l && n <= h;
  if (
    !safe(r.phases.length, 1, 8) ||
    r.transitionTicks.length !== r.phases.length - 1 ||
    !safe(r.maximumTotalSetupTicks, 0, Number.MAX_SAFE_INTEGER) ||
    !safe(r.maximumReplayTransitions, 1, 1000000) ||
    r.phases.some((p) => !p.id || !safe(p.variants.length, 1, 8)) ||
    new Set(r.phases.map((p) => p.id)).size !== r.phases.length
  )
    throw new RangeError('Invalid bounded QShell phase menu');
  const fixed = (v: QShellReservationRequest) =>
    JSON.stringify([v.tickUnit, v.schedulingModel, v.devices, v.services]);
  const contextBase = (v: QShellReservationRequest) =>
    JSON.stringify([v.contextId, v.contexts.map(({ route: _, ...c }) => c)]);
  const catalog = fixed(r.phases[0]!.variants[0]!);
  const scores = r.phases.map((p, i) => {
    const base = contextBase(p.variants[0]!);
    if (i > 0) {
      const m = r.transitionTicks[i - 1]!;
      if (
        m.length !== r.phases[i - 1]!.variants.length ||
        m.some(
          (row) =>
            row.length !== p.variants.length ||
            row.some((x) => x !== null && !safe(x, 0, Number.MAX_SAFE_INTEGER)),
        )
      )
        throw new RangeError('Invalid declared QShell phase transition matrix');
    }
    return p.variants.map((v) => {
      if (fixed(v) !== catalog || contextBase(v) !== base || !v.contexts.length)
        throw new RangeError('Unmatched QShell phase variant model');
      const a = evaluateQShellReservations(v);
      if (!a.admitted) return null;
      const latency = a.contexts.map((row) => {
        const p = BigInt(row.primary.latencyTicks),
          f = row.fallback === null ? 0n : BigInt(row.fallback.latencyTicks);
        return p > f ? p : f;
      });
      return {
        slack: latency
          .map((t, j) => BigInt(v.contexts[j]!.decodingDeadlineTicks) - t)
          .reduce((a, b) => (a < b ? a : b)),
        sum: latency.reduce((a, b) => a + b, 0n),
      } satisfies Score;
    });
  });
  const thresholds = [
    ...new Set(scores.flatMap((row) => row.flatMap((s) => (s === null ? [] : [s.slack])))),
  ].sort((a, b) => (a > b ? -1 : a < b ? 1 : 0));
  let work = 0;
  for (const threshold of thresholds) {
    let states = scores[0]!.map((s, i) =>
      s !== null && s.slack >= threshold
        ? ({ setup: 0n, sum: s.sum, indices: [i] } satisfies State)
        : null,
    );
    for (let p = 1; p < scores.length; p++) {
      const next: Array<State | null> = scores[p]!.map(() => null);
      for (const [j, s] of scores[p]!.entries()) {
        if (s === null || s.slack < threshold) continue;
        for (const [i, prior] of states.entries()) {
          if (work === r.maximumReplayTransitions)
            return {
              status: 'qshell-phase-route-work-withheld' as const,
              transitions: work,
              best: null,
            };
          work++;
          const t = r.transitionTicks[p - 1]![i]![j];
          if (t === null || t === undefined || prior === null) continue;
          const setup = prior.setup + BigInt(t);
          if (setup > BigInt(r.maximumTotalSetupTicks)) continue;
          const candidate = { setup, sum: prior.sum + s.sum, indices: [...prior.indices, j] };
          if (next[j] === null || compare(candidate, next[j]!) < 0) next[j] = candidate;
        }
      }
      states = next;
    }
    const best = states.filter((s): s is State => s !== null).sort(compare)[0];
    if (best)
      return {
        status: 'optimal-qshell-phase-route-menu' as const,
        transitions: work,
        best: {
          candidateIndices: best.indices,
          minimumSlackTicks: String(threshold),
          totalSetupTicks: String(best.setup),
          sumWorstRouteLatencyTicks: String(best.sum),
        },
        scope: 'declared-sequential-phase-loaded-service-menu-not-hardware-timing' as const,
      };
  }
  return {
    status: 'infeasible-qshell-phase-route-menu' as const,
    transitions: work,
    best: null,
    scope: 'declared-sequential-phase-loaded-service-menu-not-hardware-timing' as const,
  };
}
