import type {
  QShellRoutePlanningArtifactRequest,
  compileQShellRoutePlanningArtifact,
} from './qshell-route-planning-artifact.js';
import { verifyQShellRouteOptimization } from '../../research/qshell-route-optimization-replay.js';
export type QShellRoutePlanningArtifactReport = ReturnType<
  typeof compileQShellRoutePlanningArtifact
>;
/** Verify a returned reservation payload against the original route model
 * and independent objective proof, never calling the planner. */
export function verifyQShellRoutePlanningArtifact(
  input: QShellRoutePlanningArtifactRequest,
  claimed: QShellRoutePlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    model = r.routeOptimization;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    artifact: null,
  });
  if (!p.artifact) return { status: 'producer-withheld' as const, artifact: null };
  const verified = verifyQShellRouteOptimization(model, p.optimization, r.maximumReplayLeaves);
  if (
    verified.status !== 'verified-optimal-qshell-route' ||
    JSON.stringify(verified) !== JSON.stringify(p.replay)
  )
    return mismatch('independent complete route optimization proof differs');
  const a = p.artifact,
    v = verified.certificate;
  const { contexts, maxEvaluations: _, ...base } = model;
  const expected = {
    ...base,
    contexts: contexts.map((x, i) => ({
      ...x.context,
      route: x.candidates[v.candidateIndices[i]!]!,
    })),
  };
  if (
    !Object.is(p.status, 'verified-qshell-route-planning-artifact') ||
    !Object.is(a.hardwareExecuted, false) ||
    !Object.is(a.scope, 'declared-loaded-service-reservation-plan-not-fpga-execution') ||
    a.minimumSlackTicks !== v.minimumSlackTicks ||
    a.sumWorstRouteLatencyTicks !== v.sumWorstRouteLatencyTicks ||
    JSON.stringify(a.reservation) !== JSON.stringify(expected)
  )
    return mismatch('compiled loaded-service route reservation differs');
  return {
    status: 'verified-qshell-route-planning-artifact-replay' as const,
    artifact: {
      reservation: expected,
      minimumSlackTicks: v.minimumSlackTicks,
      hardwareExecuted: false as const,
    },
  };
}
