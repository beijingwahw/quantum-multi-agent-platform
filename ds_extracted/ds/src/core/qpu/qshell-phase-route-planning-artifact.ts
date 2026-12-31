import {
  optimizeQShellPhaseRouteMenu,
  type QShellPhaseRouteMenuRequest,
} from '../../research/qshell-phase-route-menu.js';
import { verifyQShellPhaseRouteMenu } from '../../research/qshell-phase-route-menu-replay.js';
export interface QShellPhaseRoutePlanningArtifactRequest {
  readonly menu: QShellPhaseRouteMenuRequest;
  readonly maximumCompletePaths: number;
}
/** Materialize a phase sequence and explicit setup ledger only after the
 * complete matched menu path population has been independently verified. */
export function compileQShellPhaseRoutePlanningArtifact(
  input: QShellPhaseRoutePlanningArtifactRequest,
) {
  const r = structuredClone(input),
    optimization = optimizeQShellPhaseRouteMenu(r.menu),
    replay = verifyQShellPhaseRouteMenu(r.menu, optimization, r.maximumCompletePaths);
  if (
    optimization.status !== 'optimal-qshell-phase-route-menu' ||
    replay.status !== 'verified-optimal-qshell-phase-route-menu'
  )
    return {
      status: 'qshell-phase-route-plan-withheld' as const,
      optimization,
      replay,
      artifact: null,
    };
  const best = optimization.best,
    phases = r.menu.phases.map((phase, i) => ({
      id: phase.id,
      reservation: phase.variants[best.candidateIndices[i]!]!,
      setupFromPreviousTicks:
        i === 0
          ? 0
          : r.menu.transitionTicks[i - 1]![best.candidateIndices[i - 1]!]![
              best.candidateIndices[i]!
            ]!,
    }));
  return {
    status: 'verified-qshell-phase-route-planning-artifact' as const,
    optimization,
    replay,
    artifact: {
      phases,
      totalSetupTicks: best.totalSetupTicks,
      minimumSlackTicks: best.minimumSlackTicks,
      sumWorstRouteLatencyTicks: best.sumWorstRouteLatencyTicks,
      hardwareExecuted: false as const,
      scope: 'declared-phase-route-reservation-and-setup-ledger-not-hardware-timing' as const,
    },
  };
}
