import {
  optimizeCssLossReloadSchedule,
  type CssLossReloadScheduleOptimizationRequest,
} from '../../research/css-loss-reload-schedule-optimization.js';
import { verifyCssLossReloadSchedule } from '../../research/css-loss-reload-schedule-optimization-replay.js';
export interface CssLossReloadPlanningArtifactRequest {
  readonly optimization: CssLossReloadScheduleOptimizationRequest;
  readonly maximumCompletePaths: number;
}
export interface CssLossReloadPlanningRow {
  readonly id: string;
  readonly reloadBefore: readonly number[];
  readonly activeErasures: readonly number[];
  readonly startTick: string;
  readonly completionTick: string;
}
/** Materialize the exact declared minimum-reload path and serial ledger only
 * after the complete independent path population has passed. */
export function compileCssLossReloadPlanningArtifact(input: CssLossReloadPlanningArtifactRequest) {
  const r = structuredClone(input),
    m = r.optimization,
    optimization = optimizeCssLossReloadSchedule(m),
    replay = verifyCssLossReloadSchedule(m, optimization, r.maximumCompletePaths);
  if (replay.status !== 'verified-optimal-css-loss-reload-schedule-menu')
    return {
      status: 'css-loss-reload-plan-withheld' as const,
      optimization,
      replay,
      artifact: null,
    };
  const c = replay.certificate,
    active = new Set(m.initialErasures),
    rows: CssLossReloadPlanningRow[] = [];
  let t = 0n;
  for (const [i, round] of m.rounds.entries()) {
    const reload = round.reloadOptions[c.choiceIndices[i]!]!;
    for (const q of reload) active.delete(q);
    for (const q of round.newlyLocatedErasures) active.add(q);
    const start = t + BigInt(reload.length) * BigInt(m.reloadTicksPerSlot);
    t = start + BigInt(round.durationTicks);
    rows.push({
      id: round.id,
      reloadBefore: reload,
      activeErasures: [...active].sort((a, b) => a - b),
      startTick: String(start),
      completionTick: String(t),
    });
  }
  return {
    status: 'verified-css-loss-reload-planning-artifact' as const,
    optimization,
    replay,
    artifact: {
      rows,
      totalReloads: c.totalReloads,
      totalElapsedTicks: c.totalElapsedTicks,
      finalErasures: c.finalErasures,
      hardwareExecuted: false as const,
      scope:
        'declared-optimized-reload-and-ideal-interround-recovery-not-device-execution' as const,
    },
  };
}
