import type {
  CssLossReloadPlanningArtifactRequest,
  compileCssLossReloadPlanningArtifact,
} from './css-loss-reload-planning-artifact.js';
import { verifyCssLossReloadSchedule } from '../../research/css-loss-reload-schedule-optimization-replay.js';
export type CssLossReloadPlanningArtifactReport = ReturnType<
  typeof compileCssLossReloadPlanningArtifact
>;
export function verifyCssLossReloadPlanningArtifact(
  input: CssLossReloadPlanningArtifactRequest,
  claimed: CssLossReloadPlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    m = r.optimization,
    mismatch = (reason: string) => ({ status: 'proof-mismatch' as const, reason, artifact: null });
  if (!p.artifact) return { status: 'producer-withheld' as const, artifact: null };
  const v = verifyCssLossReloadSchedule(m, p.optimization, r.maximumCompletePaths);
  if (
    v.status !== 'verified-optimal-css-loss-reload-schedule-menu' ||
    JSON.stringify(v) !== JSON.stringify(p.replay)
  )
    return mismatch('independent optimal reload path differs');
  const c = v.certificate,
    a = p.artifact;
  let active = [...m.initialErasures].sort((a, b) => a - b),
    elapsed = 0n;
  const rows = m.rounds.map((round, i) => {
    const reload = round.reloadOptions[c.choiceIndices[i]!]!;
    active = [...active.filter((q) => !reload.includes(q)), ...round.newlyLocatedErasures].sort(
      (a, b) => a - b,
    );
    const start = elapsed + BigInt(reload.length) * BigInt(m.reloadTicksPerSlot);
    elapsed = start + BigInt(round.durationTicks);
    return {
      id: round.id,
      reloadBefore: reload,
      activeErasures: active,
      startTick: String(start),
      completionTick: String(elapsed),
    };
  });
  if (
    !Object.is(p.status, 'verified-css-loss-reload-planning-artifact') ||
    !Object.is(a.hardwareExecuted, false) ||
    !Object.is(
      a.scope,
      'declared-optimized-reload-and-ideal-interround-recovery-not-device-execution',
    ) ||
    JSON.stringify(a.rows) !== JSON.stringify(rows) ||
    a.totalReloads !== c.totalReloads ||
    a.totalElapsedTicks !== c.totalElapsedTicks ||
    JSON.stringify(a.finalErasures) !== JSON.stringify(c.finalErasures)
  )
    return mismatch('materialized selected reload geometry or serial time ledger differs');
  return {
    status: 'verified-css-loss-reload-planning-artifact-replay' as const,
    artifact: {
      totalReloads: c.totalReloads,
      totalElapsedTicks: c.totalElapsedTicks,
      hardwareExecuted: false as const,
    },
  };
}
