import type {
  CssLossReloadScheduleOptimizationRequest,
  optimizeCssLossReloadSchedule,
} from './css-loss-reload-schedule-optimization.js';
import { verifyCssLocatedErasureUnknownError } from './css-located-erasure-unknown-error-guarantee-replay.js';
export type CssLossReloadScheduleOptimizationReport = ReturnType<
  typeof optimizeCssLossReloadSchedule
>;
/** Independent full Cartesian reload menu census. Uses explicit sorted
 * coordinate sets, independently replays every supplied geometry proof, and
 * never invokes the dynamic program or its dominance logic. */
export function verifyCssLossReloadSchedule(
  input: CssLossReloadScheduleOptimizationRequest,
  claimed: CssLossReloadScheduleOptimizationReport,
  maximumCompletePaths: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    g = r.geometry,
    n = g.qubits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  const valid = (x: readonly number[]) =>
    new Set(x).size === x.length && x.every((q) => safe(q, 0, n - 1));
  const canonical = (x: readonly number[]) => [...x].sort((a, b) => a - b),
    key = (i: number, x: readonly number[]) => i + ':' + canonical(x).join(',');
  if (
    !Object.is(r.assumption, 'ideal-logical-recovery-between-declared-rounds') ||
    !safe(n, 1, 16) ||
    !safe(g.maximumRegions, 1, 100000) ||
    !safe(g.maximumRankWork, 1, 50000000) ||
    !safe(r.rounds.length, 1, 12) ||
    new Set(r.rounds.map((x) => x.id)).size !== r.rounds.length ||
    !valid(r.initialErasures) ||
    !safe(r.reloadTicksPerSlot, 0, Number.MAX_SAFE_INTEGER) ||
    !safe(r.maximumTotalReloads, 0, 192) ||
    !safe(r.maximumTotalTicks, 0, Number.MAX_SAFE_INTEGER) ||
    !safe(r.maximumTransitions, 1, 100000) ||
    !safe(r.maximumGeometryProofs, 1, 128) ||
    !safe(r.maximumDeclaredTotalRegions, 1, 12800000) ||
    !safe(r.maximumDeclaredTotalRankWork, 1, 6400000000) ||
    !safe(maximumCompletePaths, 1, 100000) ||
    r.rounds.some(
      (x) =>
        !x.id ||
        !valid(x.newlyLocatedErasures) ||
        !safe(x.maximumUnknownErrors, 0, 10) ||
        !safe(x.durationTicks, 0, Number.MAX_SAFE_INTEGER) ||
        !safe(x.reloadOptions.length, 1, 8) ||
        x.reloadOptions.some((y) => !valid(y)) ||
        new Set(x.reloadOptions.map((y) => canonical(y).join(','))).size !== x.reloadOptions.length,
    )
  )
    throw new RangeError('Invalid bounded CSS reload schedule replay');
  if (
    r.maximumGeometryProofs * g.maximumRegions > r.maximumDeclaredTotalRegions ||
    r.maximumGeometryProofs * g.maximumRankWork > r.maximumDeclaredTotalRankWork
  )
    throw new RangeError('Declared aggregate reload replay cap exceeded');
  if (p.status === 'css-loss-reload-schedule-work-withheld')
    return { status: 'producer-withheld' as const, certificate: null };
  if (
    !Object.is(
      p.scope,
      'declared-finite-persistent-erasure-reload-menu-with-ideal-interround-recovery',
    ) ||
    !safe(p.transitions, 0, r.maximumTransitions) ||
    p.evidence.length > r.maximumGeometryProofs
  )
    return mismatch('original reload model scope or declared work differs');
  const paths = r.rounds.reduce((v, x) => v * x.reloadOptions.length, 1);
  if (paths > maximumCompletePaths)
    return { status: 'independent-css-loss-reload-path-cap-withheld' as const, certificate: null };
  const cache = new Map<string, boolean>();
  for (const e of p.evidence) {
    if (
      !safe(e.roundIndex, 0, r.rounds.length - 1) ||
      !valid(e.activeErasures) ||
      JSON.stringify(e.activeErasures) !== JSON.stringify(canonical(e.activeErasures))
    )
      return mismatch('invalid original geometry evidence identity');
    const k = key(e.roundIndex, e.activeErasures);
    if (cache.has(k)) return mismatch('duplicate reload geometry evidence');
    const v = verifyCssLocatedErasureUnknownError(
      {
        ...g,
        locatedErasures: e.activeErasures,
        maximumUnknownErrors: r.rounds[e.roundIndex]!.maximumUnknownErrors,
      },
      e.proof,
    );
    if (!v.certificate || JSON.stringify(v) !== JSON.stringify(e.replay))
      return mismatch('independent reload geometry evidence differs');
    cache.set(k, v.status === 'verified-css-located-erasure-unknown-error-guarantee');
  }
  const used = new Set<string>();
  let best: { choices: number[]; reloads: number; elapsed: bigint; active: number[] } | null = null,
    feasiblePaths = 0;
  for (let code = 0; code < paths; code++) {
    let rem = code;
    const choices = new Array<number>(r.rounds.length);
    for (let i = choices.length - 1; i >= 0; i--) {
      const radix = r.rounds[i]!.reloadOptions.length;
      choices[i] = rem % radix;
      rem = Math.floor(rem / radix);
    }
    let active = canonical(r.initialErasures),
      reloads = 0,
      elapsed = 0n,
      admitted = true;
    for (const [i, j] of choices.entries()) {
      const round = r.rounds[i]!,
        reload = round.reloadOptions[j]!;
      if (reload.some((q) => !active.includes(q))) {
        admitted = false;
        break;
      }
      active = active.filter((q) => !reload.includes(q));
      if (round.newlyLocatedErasures.some((q) => active.includes(q))) {
        admitted = false;
        break;
      }
      active = canonical([...active, ...round.newlyLocatedErasures]);
      reloads += reload.length;
      elapsed += BigInt(round.durationTicks) + BigInt(reload.length) * BigInt(r.reloadTicksPerSlot);
      if (reloads > r.maximumTotalReloads || elapsed > BigInt(r.maximumTotalTicks)) {
        admitted = false;
        break;
      }
      const k = key(i, active),
        verified = cache.get(k);
      if (verified === undefined)
        return mismatch('complete path census lacks a required geometry proof');
      used.add(k);
      if (!verified) {
        admitted = false;
        break;
      }
    }
    if (!admitted) continue;
    feasiblePaths++;
    if (!best || reloads < best.reloads) best = { choices, reloads, elapsed, active };
  }
  if (used.size !== cache.size)
    return mismatch('extra geometry evidence outside complete declared path population');
  if (!best)
    return p.status === 'infeasible-css-loss-reload-schedule-menu' && Object.is(p.certificate, null)
      ? {
          status: 'verified-infeasible-css-loss-reload-schedule-menu' as const,
          certificate: { completePaths: paths, feasiblePaths },
        }
      : mismatch('independent reload path infeasibility differs');
  if (
    p.status !== 'optimal-css-loss-reload-schedule-menu' ||
    Object.is(p.certificate, null) ||
    Object.is(p.certificate, undefined) ||
    !Object.is(p.certificate.hardwareExecuted, false) ||
    p.certificate.totalReloads !== best.reloads ||
    p.certificate.totalElapsedTicks !== String(best.elapsed) ||
    JSON.stringify(p.certificate.choiceIndices) !== JSON.stringify(best.choices) ||
    JSON.stringify(p.certificate.finalErasures) !== JSON.stringify(best.active)
  )
    return mismatch('independent optimal reload path or final resource ledger differs');
  return {
    status: 'verified-optimal-css-loss-reload-schedule-menu' as const,
    certificate: {
      completePaths: paths,
      feasiblePaths,
      choiceIndices: best.choices,
      totalReloads: best.reloads,
      totalElapsedTicks: String(best.elapsed),
      finalErasures: best.active,
      hardwareExecuted: false as const,
    },
  };
}
