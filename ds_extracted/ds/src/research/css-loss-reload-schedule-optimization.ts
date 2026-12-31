import {
  certifyCssLocatedErasureUnknownError,
  type CssLocatedErasureUnknownErrorRequest,
} from './css-located-erasure-unknown-error-guarantee.js';
import {
  verifyCssLocatedErasureUnknownError,
  type CssLocatedErasureUnknownErrorReport,
} from './css-located-erasure-unknown-error-guarantee-replay.js';
export interface CssLossReloadScheduleOptimizationRequest {
  readonly geometry: Omit<
    CssLocatedErasureUnknownErrorRequest,
    'locatedErasures' | 'maximumUnknownErrors'
  >;
  readonly initialErasures: readonly number[];
  readonly rounds: ReadonlyArray<{
    readonly id: string;
    readonly newlyLocatedErasures: readonly number[];
    readonly maximumUnknownErrors: number;
    readonly durationTicks: number;
    readonly reloadOptions: ReadonlyArray<readonly number[]>;
  }>;
  readonly assumption: 'ideal-logical-recovery-between-declared-rounds';
  readonly reloadTicksPerSlot: number;
  readonly maximumTotalReloads: number;
  readonly maximumTotalTicks: number;
  readonly maximumTransitions: number;
  readonly maximumGeometryProofs: number;
  readonly maximumDeclaredTotalRegions: number;
  readonly maximumDeclaredTotalRankWork: number;
}
export interface CssLossReloadGeometryEvidence {
  readonly roundIndex: number;
  readonly activeErasures: readonly number[];
  readonly proof: CssLocatedErasureUnknownErrorReport;
  readonly replay: ReturnType<typeof verifyCssLocatedErasureUnknownError>;
}
type State = { reloads: number; choices: number[] };
const lex = (a: readonly number[], b: readonly number[]) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
};
/** Exact bounded dynamic program over persistent erasure states and declared
 * reload menus. For equal state/round fewer reloads dominates, since all
 * future costs are nonnegative and time is determined by total reloads. */
export function optimizeCssLossReloadSchedule(input: CssLossReloadScheduleOptimizationRequest) {
  const r = structuredClone(input),
    g = r.geometry,
    n = g.qubits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  const sites = (x: readonly number[]) =>
    new Set(x).size === x.length && x.every((q) => safe(q, 0, n - 1));
  const mask = (x: readonly number[]) => x.reduce((s, q) => s | (1 << q), 0),
    xs = (m: number) => Array.from({ length: n }, (_, i) => i).filter((i) => (m & (1 << i)) !== 0);
  if (
    !Object.is(r.assumption, 'ideal-logical-recovery-between-declared-rounds') ||
    !safe(n, 1, 16) ||
    !safe(g.maximumRegions, 1, 100000) ||
    !safe(g.maximumRankWork, 1, 50000000) ||
    !safe(r.rounds.length, 1, 12) ||
    new Set(r.rounds.map((x) => x.id)).size !== r.rounds.length ||
    !sites(r.initialErasures) ||
    !safe(r.reloadTicksPerSlot, 0, Number.MAX_SAFE_INTEGER) ||
    !safe(r.maximumTotalReloads, 0, 192) ||
    !safe(r.maximumTotalTicks, 0, Number.MAX_SAFE_INTEGER) ||
    !safe(r.maximumTransitions, 1, 100000) ||
    !safe(r.maximumGeometryProofs, 1, 128) ||
    !safe(r.maximumDeclaredTotalRegions, 1, 12800000) ||
    !safe(r.maximumDeclaredTotalRankWork, 1, 6400000000) ||
    r.rounds.some(
      (q) =>
        !q.id ||
        !sites(q.newlyLocatedErasures) ||
        !safe(q.maximumUnknownErrors, 0, 10) ||
        !safe(q.durationTicks, 0, Number.MAX_SAFE_INTEGER) ||
        !safe(q.reloadOptions.length, 1, 8) ||
        q.reloadOptions.some((x) => !sites(x)) ||
        new Set(q.reloadOptions.map(mask)).size !== q.reloadOptions.length,
    )
  )
    throw new RangeError('Invalid bounded reload schedule optimization');
  if (
    r.maximumGeometryProofs * g.maximumRegions > r.maximumDeclaredTotalRegions ||
    r.maximumGeometryProofs * g.maximumRankWork > r.maximumDeclaredTotalRankWork
  )
    throw new RangeError('Declared aggregate reload proof resource cap exceeded');
  const evidence: CssLossReloadGeometryEvidence[] = [],
    cache = new Map<string, boolean>(),
    scope =
      'declared-finite-persistent-erasure-reload-menu-with-ideal-interround-recovery' as const;
  const withheld = (reason: string) => ({
    status: 'css-loss-reload-schedule-work-withheld' as const,
    reason,
    transitions,
    evidence,
    scope,
    certificate: null,
  });
  let transitions = 0,
    baseTicks = 0n,
    states = new Map<number, State>([[mask(r.initialErasures), { reloads: 0, choices: [] }]]);
  for (const [i, round] of r.rounds.entries()) {
    baseTicks += BigInt(round.durationTicks);
    const next = new Map<number, State>(),
      loss = mask(round.newlyLocatedErasures);
    for (const [active, prior] of states.entries())
      for (const [j, reload] of round.reloadOptions.entries()) {
        if (transitions === r.maximumTransitions) return withheld('transition cap');
        transitions++;
        const removal = mask(reload);
        if ((active & removal) !== removal) continue;
        const after = active & ~removal;
        if ((after & loss) !== 0) continue;
        const current = after | loss,
          reloads = prior.reloads + reload.length,
          elapsed = baseTicks + BigInt(reloads) * BigInt(r.reloadTicksPerSlot);
        if (reloads > r.maximumTotalReloads || elapsed > BigInt(r.maximumTotalTicks)) continue;
        const key = i + ':' + current;
        let admitted = cache.get(key);
        if (admitted === undefined) {
          if (evidence.length === r.maximumGeometryProofs)
            return withheld('geometry proof count cap');
          const request = {
            ...g,
            locatedErasures: xs(current),
            maximumUnknownErrors: round.maximumUnknownErrors,
          };
          const proof = certifyCssLocatedErasureUnknownError(request),
            replay = verifyCssLocatedErasureUnknownError(request, proof);
          evidence.push({ roundIndex: i, activeErasures: request.locatedErasures, proof, replay });
          if (
            replay.status !== 'verified-css-located-erasure-unknown-error-guarantee' &&
            replay.status !== 'verified-css-located-erasure-counterexample-region'
          )
            return withheld('independent geometry proof unresolved');
          admitted = replay.status === 'verified-css-located-erasure-unknown-error-guarantee';
          cache.set(key, admitted);
        }
        if (!admitted) continue;
        const c = { reloads, choices: [...prior.choices, j] },
          previous = next.get(current);
        if (
          !previous ||
          reloads < previous.reloads ||
          (reloads === previous.reloads && lex(c.choices, previous.choices) < 0)
        )
          next.set(current, c);
      }
    states = next;
    if (!states.size) break;
  }
  const best = [...states.entries()].sort(
    (a, b) => a[1].reloads - b[1].reloads || lex(a[1].choices, b[1].choices),
  )[0];
  if (!best)
    return {
      status: 'infeasible-css-loss-reload-schedule-menu' as const,
      transitions,
      evidence,
      scope,
      certificate: null,
    };
  const [active, state] = best;
  return {
    status: 'optimal-css-loss-reload-schedule-menu' as const,
    transitions,
    evidence,
    scope,
    certificate: {
      choiceIndices: state.choices,
      totalReloads: state.reloads,
      totalElapsedTicks: String(baseTicks + BigInt(state.reloads) * BigInt(r.reloadTicksPerSlot)),
      finalErasures: xs(active),
      hardwareExecuted: false as const,
    },
  };
}
