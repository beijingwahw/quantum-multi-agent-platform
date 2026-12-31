import {
  compileCssHierarchicalLossResourceAdmission,
  type CssHierarchicalLossResourceAdmissionRequest,
} from './css-hierarchical-loss-resource-admission.js';
import type { CssLocatedErasureUnknownErrorRequest } from '../../research/css-located-erasure-unknown-error-guarantee.js';
import type { CssDistanceProofSearchRequest } from '../../research/css-distance-proof-search.js';
export interface CssLossAwareRoundScheduleRequest {
  readonly geometryModel: Omit<
    CssLocatedErasureUnknownErrorRequest,
    'locatedErasures' | 'maximumUnknownErrors'
  >;
  readonly globalSearch?: CssDistanceProofSearchRequest;
  readonly initialErasures: readonly number[];
  readonly rounds: ReadonlyArray<{
    readonly id: string;
    readonly reloadBefore: readonly number[];
    readonly newlyLocatedErasures: readonly number[];
    readonly maximumUnknownErrors: number;
    readonly durationTicks: number;
  }>;
  readonly reloadTicksPerSlot: number;
  readonly maximumTotalReloads: number;
  readonly maximumTotalTicks: number;
  readonly maximumDecompositionWorkPerRound: number;
  readonly maximumDeclaredTotalRegions: number;
  readonly maximumDeclaredTotalRankWork: number;
  readonly maximumDeclaredTotalGlobalNodes: number;
  readonly maximumDeclaredTotalDecompositionWork: number;
  readonly assumption: 'ideal-logical-recovery-between-declared-rounds';
}
export interface CssLossAwareRoundScheduleRow {
  readonly id: string;
  readonly activeErasures: readonly number[];
  readonly reloadedSlots: number;
  readonly startTick: string;
  readonly completionTick: string;
  readonly proof: ReturnType<typeof compileCssHierarchicalLossResourceAdmission>;
}
/** Declared persistent-loss schedule. Unknown faults are bounded separately
 * per round under the explicit ideal recovery assumption. No device issue. */
export function compileCssLossAwareRoundScheduleArtifact(input: CssLossAwareRoundScheduleRequest) {
  const r = structuredClone(input),
    g = r.geometryModel,
    n = g.qubits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  const validSites = (xs: readonly number[]) =>
    new Set(xs).size === xs.length && xs.every((x) => safe(x, 0, n - 1));
  if (
    !Object.is(r.assumption, 'ideal-logical-recovery-between-declared-rounds') ||
    !safe(n, 1, 128) ||
    !safe(r.rounds.length, 1, 32) ||
    new Set(r.rounds.map((x) => x.id)).size !== r.rounds.length ||
    !validSites(r.initialErasures) ||
    !safe(g.maximumRegions, 1, 100000) ||
    !safe(g.maximumRankWork, 1, 50000000) ||
    !safe(r.reloadTicksPerSlot, 0, Number.MAX_SAFE_INTEGER) ||
    !safe(r.maximumTotalReloads, 0, 4096) ||
    !safe(r.maximumTotalTicks, 0, Number.MAX_SAFE_INTEGER) ||
    !safe(r.maximumDecompositionWorkPerRound, 1, 100000000) ||
    !safe(r.maximumDeclaredTotalRegions, 1, 3200000) ||
    !safe(r.maximumDeclaredTotalRankWork, 1, 1600000000) ||
    !safe(r.maximumDeclaredTotalGlobalNodes, 0, 1280000) ||
    !safe(r.maximumDeclaredTotalDecompositionWork, 1, 3200000000) ||
    !safe(r.globalSearch?.maximumNodesPerSector ?? 0, 0, 20000) ||
    r.rounds.some(
      (x) =>
        !x.id ||
        !validSites(x.reloadBefore) ||
        !validSites(x.newlyLocatedErasures) ||
        !safe(x.maximumUnknownErrors, 0, 10) ||
        !safe(x.durationTicks, 0, Number.MAX_SAFE_INTEGER),
    )
  )
    throw new RangeError('Invalid bounded declared CSS loss round schedule');
  if (
    r.rounds.length * g.maximumRegions > r.maximumDeclaredTotalRegions ||
    r.rounds.length * g.maximumRankWork > r.maximumDeclaredTotalRankWork ||
    r.rounds.length * 2 * (r.globalSearch?.maximumNodesPerSector ?? 0) >
      r.maximumDeclaredTotalGlobalNodes ||
    r.rounds.length * r.maximumDecompositionWorkPerRound > r.maximumDeclaredTotalDecompositionWork
  )
    throw new RangeError('Declared aggregate loss schedule proof resource cap exceeded');
  const active = new Set(r.initialErasures),
    rows: CssLossAwareRoundScheduleRow[] = [];
  let elapsed = 0n,
    reloads = 0;
  const withheld = (reason: string) => ({
    status: 'css-loss-round-schedule-withheld' as const,
    reason,
    artifact: null,
  });
  for (const round of r.rounds) {
    for (const q of round.reloadBefore) {
      if (!active.delete(q))
        throw new RangeError('Reload declared for a slot not currently erased');
    }
    for (const q of round.newlyLocatedErasures) {
      if (active.has(q)) throw new RangeError('New loss declared on already erased slot');
      active.add(q);
    }
    reloads += round.reloadBefore.length;
    const start = elapsed + BigInt(round.reloadBefore.length) * BigInt(r.reloadTicksPerSlot),
      end = start + BigInt(round.durationTicks);
    if (reloads > r.maximumTotalReloads || end > BigInt(r.maximumTotalTicks))
      return withheld('declared cumulative reload or time budget exceeded');
    const geometry = {
      ...g,
      locatedErasures: [...active].sort((a, b) => a - b),
      maximumUnknownErrors: round.maximumUnknownErrors,
    };
    const request: CssHierarchicalLossResourceAdmissionRequest = {
      loss: { geometry, ...(r.globalSearch === undefined ? {} : { globalSearch: r.globalSearch }) },
      maximumDecompositionWork: r.maximumDecompositionWorkPerRound,
    };
    const proof = compileCssHierarchicalLossResourceAdmission(request);
    if (!proof.artifact)
      return withheld('independently verified round correctability absent: ' + round.id);
    rows.push({
      id: round.id,
      activeErasures: geometry.locatedErasures,
      reloadedSlots: round.reloadBefore.length,
      startTick: String(start),
      completionTick: String(end),
      proof,
    });
    elapsed = end;
  }
  return {
    status: 'verified-css-loss-round-schedule-artifact' as const,
    artifact: {
      rows,
      totalElapsedTicks: String(elapsed),
      totalReloads: reloads,
      finalErasures: [...active].sort((a, b) => a - b),
      hardwareExecuted: false as const,
      scope: 'declared-persistent-loss-and-ideal-interround-recovery-not-device-execution' as const,
    },
  };
}
