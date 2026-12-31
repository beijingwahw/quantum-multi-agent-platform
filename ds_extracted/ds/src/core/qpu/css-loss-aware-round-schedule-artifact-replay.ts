import type {
  CssLossAwareRoundScheduleRequest,
  compileCssLossAwareRoundScheduleArtifact,
} from './css-loss-aware-round-schedule-artifact.js';
import { verifyCssHierarchicalLossResourceAdmission } from './css-hierarchical-loss-resource-admission-replay.js';
export type CssLossAwareRoundScheduleReport = ReturnType<
  typeof compileCssLossAwareRoundScheduleArtifact
>;
export function verifyCssLossAwareRoundScheduleArtifact(
  input: CssLossAwareRoundScheduleRequest,
  claimed: CssLossAwareRoundScheduleReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    g = r.geometryModel,
    n = g.qubits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    artifact: null,
  });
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
    throw new RangeError('Invalid bounded CSS loss schedule replay');
  if (
    r.rounds.length * g.maximumRegions > r.maximumDeclaredTotalRegions ||
    r.rounds.length * g.maximumRankWork > r.maximumDeclaredTotalRankWork ||
    r.rounds.length * 2 * (r.globalSearch?.maximumNodesPerSector ?? 0) >
      r.maximumDeclaredTotalGlobalNodes ||
    r.rounds.length * r.maximumDecompositionWorkPerRound > r.maximumDeclaredTotalDecompositionWork
  )
    throw new RangeError('Declared aggregate loss schedule replay cap exceeded');
  if (!p.artifact) return { status: 'producer-withheld' as const, artifact: null };
  const a = p.artifact;
  if (
    !Object.is(p.status, 'verified-css-loss-round-schedule-artifact') ||
    !Object.is(a.hardwareExecuted, false) ||
    !Object.is(
      a.scope,
      'declared-persistent-loss-and-ideal-interround-recovery-not-device-execution',
    ) ||
    a.rows.length !== r.rounds.length
  )
    return mismatch('round schedule scope or population differs');
  let active = [...r.initialErasures].sort((a, b) => a - b),
    elapsed = 0n,
    reloads = 0;
  for (const [i, round] of r.rounds.entries()) {
    if (round.reloadBefore.some((q) => !active.includes(q)))
      throw new RangeError('Independent replay invalid reload of non-erased slot');
    active = active.filter((q) => !round.reloadBefore.includes(q));
    if (round.newlyLocatedErasures.some((q) => active.includes(q)))
      throw new RangeError('Independent replay duplicate persistent loss');
    active = [...active, ...round.newlyLocatedErasures].sort((a, b) => a - b);
    reloads += round.reloadBefore.length;
    const start = elapsed + BigInt(round.reloadBefore.length) * BigInt(r.reloadTicksPerSlot);
    elapsed = start + BigInt(round.durationTicks);
    const row = a.rows[i]!;
    if (
      reloads > r.maximumTotalReloads ||
      elapsed > BigInt(r.maximumTotalTicks) ||
      row.id !== round.id ||
      row.reloadedSlots !== round.reloadBefore.length ||
      JSON.stringify(row.activeErasures) !== JSON.stringify(active) ||
      row.startTick !== String(start) ||
      row.completionTick !== String(elapsed)
    )
      return mismatch('independent persistent erasure or reload/time ledger differs');
    const v = verifyCssHierarchicalLossResourceAdmission(
      {
        loss: {
          geometry: {
            ...g,
            locatedErasures: active,
            maximumUnknownErrors: round.maximumUnknownErrors,
          },
          ...(r.globalSearch === undefined ? {} : { globalSearch: r.globalSearch }),
        },
        maximumDecompositionWork: r.maximumDecompositionWorkPerRound,
      },
      row.proof,
    );
    if (!v.artifact) return mismatch('independent declared round correctability differs');
  }
  if (
    a.totalElapsedTicks !== String(elapsed) ||
    a.totalReloads !== reloads ||
    JSON.stringify(a.finalErasures) !== JSON.stringify(active)
  )
    return mismatch('independent final loss resource ledger differs');
  return {
    status: 'verified-css-loss-round-schedule-artifact-replay' as const,
    artifact: {
      rounds: r.rounds.length,
      totalElapsedTicks: String(elapsed),
      totalReloads: reloads,
      finalErasures: active,
      hardwareExecuted: false as const,
    },
  };
}
