import {
  optimizeQShellRoutes,
  type QShellRouteOptimizationRequest,
} from '../../research/qshell-route-optimization.js';
import { verifyQShellRouteOptimization } from '../../research/qshell-route-optimization-replay.js';
import type { QShellReservationRequest } from '../../research/qshell-reservation-admission.js';
export interface QShellRoutePlanningArtifactRequest {
  readonly routeOptimization: QShellRouteOptimizationRequest;
  readonly maximumReplayLeaves: number;
}
/** Produce a complete declared loaded-service planning artifact only where
 * independent exhaustive replay verifies the entire optimization population. */
export function compileQShellRoutePlanningArtifact(input: QShellRoutePlanningArtifactRequest) {
  const r = structuredClone(input),
    model = r.routeOptimization;
  const optimization = optimizeQShellRoutes(model);
  const replay = verifyQShellRouteOptimization(model, optimization, r.maximumReplayLeaves);
  if (
    optimization.status !== 'optimal' ||
    !optimization.best ||
    replay.status !== 'verified-optimal-qshell-route'
  )
    return {
      status: 'qshell-route-planning-artifact-withheld' as const,
      optimization,
      replay,
      artifact: null,
    };
  const selected = optimization.best;
  const { contexts, maxEvaluations: _, ...base } = model;
  const reservation: QShellReservationRequest = {
    ...base,
    contexts: contexts.map((x, i) => ({
      ...x.context,
      route: x.candidates[selected.candidateIndices[i]!]!,
    })),
  };
  return {
    status: 'verified-qshell-route-planning-artifact' as const,
    optimization,
    replay,
    artifact: {
      reservation,
      minimumSlackTicks: optimization.best.minimumSlackTicks,
      sumWorstRouteLatencyTicks: optimization.best.sumWorstRouteLatencyTicks,
      hardwareExecuted: false as const,
      scope: 'declared-loaded-service-reservation-plan-not-fpga-execution' as const,
    },
  };
}
