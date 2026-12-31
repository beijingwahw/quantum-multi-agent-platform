import type {
  QShellPhaseRoutePlanningArtifactRequest,
  compileQShellPhaseRoutePlanningArtifact,
} from './qshell-phase-route-planning-artifact.js';
import { verifyQShellPhaseRouteMenu } from '../../research/qshell-phase-route-menu-replay.js';
export type QShellPhaseRoutePlanningArtifactReport = ReturnType<
  typeof compileQShellPhaseRoutePlanningArtifact
>;
export function verifyQShellPhaseRoutePlanningArtifact(
  input: QShellPhaseRoutePlanningArtifactRequest,
  claimed: QShellPhaseRoutePlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    artifact: null,
  });
  if (!p.artifact) return { status: 'producer-withheld' as const, artifact: null };
  const v = verifyQShellPhaseRouteMenu(r.menu, p.optimization, r.maximumCompletePaths);
  if (
    v.status !== 'verified-optimal-qshell-phase-route-menu' ||
    JSON.stringify(v) !== JSON.stringify(p.replay)
  )
    return mismatch('independent complete phase optimum differs');
  const c = v.certificate,
    a = p.artifact;
  const phases = r.menu.phases.map((phase, i) => ({
    id: phase.id,
    reservation: phase.variants[c.candidateIndices[i]!]!,
    setupFromPreviousTicks:
      i === 0
        ? 0
        : r.menu.transitionTicks[i - 1]![c.candidateIndices[i - 1]!]![c.candidateIndices[i]!]!,
  }));
  if (
    !Object.is(p.status, 'verified-qshell-phase-route-planning-artifact') ||
    !Object.is(a.hardwareExecuted, false) ||
    !Object.is(a.scope, 'declared-phase-route-reservation-and-setup-ledger-not-hardware-timing') ||
    JSON.stringify(a.phases) !== JSON.stringify(phases) ||
    a.totalSetupTicks !== c.totalSetupTicks ||
    a.minimumSlackTicks !== c.minimumSlackTicks ||
    a.sumWorstRouteLatencyTicks !== c.sumWorstRouteLatencyTicks
  )
    return mismatch('materialized phase reservation or setup ledger differs');
  return {
    status: 'verified-qshell-phase-route-planning-artifact-replay' as const,
    artifact: {
      phaseCount: phases.length,
      totalSetupTicks: c.totalSetupTicks,
      minimumSlackTicks: c.minimumSlackTicks,
      hardwareExecuted: false as const,
    },
  };
}
