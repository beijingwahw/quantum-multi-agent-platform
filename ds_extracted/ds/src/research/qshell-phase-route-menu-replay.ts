import {
  evaluateQShellReservations,
  type QShellReservationRequest,
} from './qshell-reservation-admission.js';
import type {
  optimizeQShellPhaseRouteMenu,
  QShellPhaseRouteMenuRequest,
} from './qshell-phase-route-menu.js';
export type QShellPhaseRouteMenuReport = ReturnType<typeof optimizeQShellPhaseRouteMenu>;
/** Independent mixed-radix complete path census, no threshold recurrence or
 * dominance pruning. Canonical per-variant admission is reused, while all
 * interphase transitions and lexicographic objectives are replayed directly. */
export function verifyQShellPhaseRouteMenu(
  input: QShellPhaseRouteMenuRequest,
  claimed: QShellPhaseRouteMenuReport,
  maximumCompletePaths: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (n: number, l: number, h: number) => Number.isSafeInteger(n) && n >= l && n <= h;
  if (
    !safe(r.phases.length, 1, 8) ||
    r.transitionTicks.length !== r.phases.length - 1 ||
    !safe(r.maximumTotalSetupTicks, 0, Number.MAX_SAFE_INTEGER) ||
    !safe(r.maximumReplayTransitions, 1, 1000000) ||
    !safe(maximumCompletePaths, 1, 100000) ||
    r.phases.some((x) => !x.id || !safe(x.variants.length, 1, 8)) ||
    new Set(r.phases.map((x) => x.id)).size !== r.phases.length
  )
    throw new RangeError('Invalid QShell phase replay request');
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (p.status === 'qshell-phase-route-work-withheld')
    return { status: 'producer-withheld' as const, certificate: null };
  if (
    !safe(p.transitions, 0, r.maximumReplayTransitions) ||
    !Object.is(p.scope, 'declared-sequential-phase-loaded-service-menu-not-hardware-timing')
  )
    return mismatch('producer phase scope or transition population differs');
  const catalog = (v: QShellReservationRequest) =>
    JSON.stringify([v.tickUnit, v.schedulingModel, v.devices, v.services]);
  const original = catalog(r.phases[0]!.variants[0]!);
  const key = (v: QShellReservationRequest) =>
    JSON.stringify([v.contextId, v.contexts.map(({ route: _, ...c }) => c)]);
  const values = r.phases.map((phase, i) => {
    if (i > 0) {
      const m = r.transitionTicks[i - 1]!;
      if (
        m.length !== r.phases[i - 1]!.variants.length ||
        m.some(
          (row) =>
            row.length !== phase.variants.length ||
            row.some((x) => x !== null && !safe(x, 0, Number.MAX_SAFE_INTEGER)),
        )
      )
        throw new RangeError('Invalid QShell phase replay transitions');
    }
    const base = key(phase.variants[0]!);
    return phase.variants.map((v) => {
      if (!v.contexts.length || catalog(v) !== original || key(v) !== base)
        throw new RangeError('Unmatched QShell replay variant');
      const report = evaluateQShellReservations(v);
      if (!report.admitted) return null;
      let slack = BigInt(Number.MAX_SAFE_INTEGER),
        sum = 0n;
      for (const [j, c] of report.contexts.entries()) {
        const a = BigInt(c.primary.latencyTicks),
          b = c.fallback === null ? 0n : BigInt(c.fallback.latencyTicks),
          worst = a > b ? a : b,
          s = BigInt(v.contexts[j]!.decodingDeadlineTicks) - worst;
        if (s < slack) slack = s;
        sum += worst;
      }
      return { slack, sum };
    });
  });
  const total = r.phases.reduce((a, b) => a * b.variants.length, 1);
  if (total > maximumCompletePaths)
    return {
      status: 'independent-qshell-phase-route-replay-work-withheld' as const,
      certificate: null,
    };
  type Result = { indices: number[]; slack: bigint; setup: bigint; sum: bigint };
  let best: Result | null = null,
    admittedPaths = 0;
  for (let code = 0; code < total; code++) {
    let rem = code;
    const indices = new Array<number>(r.phases.length);
    for (let j = indices.length - 1; j >= 0; j--) {
      const radix = r.phases[j]!.variants.length;
      indices[j] = rem % radix;
      rem = Math.floor(rem / radix);
    }
    let slack = BigInt(Number.MAX_SAFE_INTEGER),
      setup = 0n,
      sum = 0n,
      admit = true;
    for (const [i, j] of indices.entries()) {
      const s = values[i]![j];
      if (!s) {
        admit = false;
        break;
      }
      if (s.slack < slack) slack = s.slack;
      sum += s.sum;
      if (i > 0) {
        const t = r.transitionTicks[i - 1]![indices[i - 1]!]![j];
        if (t === null || t === undefined) {
          admit = false;
          break;
        }
        setup += BigInt(t);
      }
    }
    if (!admit || setup > BigInt(r.maximumTotalSetupTicks)) continue;
    admittedPaths++;
    if (
      best === null ||
      slack > best.slack ||
      (slack === best.slack && (setup < best.setup || (setup === best.setup && sum < best.sum)))
    )
      best = { indices, slack, setup, sum };
  }
  if (!best)
    return p.status === 'infeasible-qshell-phase-route-menu' && Object.is(p.best, null)
      ? {
          status: 'verified-infeasible-qshell-phase-route-menu' as const,
          certificate: { completePaths: total, admittedPaths },
        }
      : mismatch('independent path infeasibility differs');
  if (
    p.status !== 'optimal-qshell-phase-route-menu' ||
    JSON.stringify(p.best.candidateIndices) !== JSON.stringify(best.indices) ||
    p.best.minimumSlackTicks !== String(best.slack) ||
    p.best.totalSetupTicks !== String(best.setup) ||
    p.best.sumWorstRouteLatencyTicks !== String(best.sum)
  )
    return mismatch('independent phase path optimum differs');
  return {
    status: 'verified-optimal-qshell-phase-route-menu' as const,
    certificate: {
      completePaths: total,
      admittedPaths,
      candidateIndices: best.indices,
      minimumSlackTicks: String(best.slack),
      totalSetupTicks: String(best.setup),
      sumWorstRouteLatencyTicks: String(best.sum),
      hardwareExecuted: false as const,
    },
  };
}
