import {
  compileQShellRoutePlanningArtifact,
  type QShellRoutePlanningArtifactRequest,
} from './qshell-route-planning-artifact.js';
import {
  replayQShellRoundRobinTrace,
  type QShellTraceRecord,
} from '../../research/qshell-round-robin-trace.js';
import { verifyQShellRoundRobinTrace } from '../../research/qshell-round-robin-trace-replay.js';
export interface QShellTracePlanningArtifactRequest {
  readonly routes: QShellRoutePlanningArtifactRequest;
  readonly records: readonly QShellTraceRecord[];
  readonly maximumTraceWork: number;
  readonly maximumTraceReplayWork: number;
}
/** Bind an independently optimized loaded-service plan to a declared finite
 * trace. The result only attests model behavior and supplied record identity. */
export function compileQShellTracePlanningArtifact(input: QShellTracePlanningArtifactRequest) {
  const r = structuredClone(input);
  const routes = compileQShellRoutePlanningArtifact(r.routes);
  if (!routes.artifact)
    return {
      status: 'qshell-trace-planning-withheld' as const,
      routes,
      trace: null,
      replay: null,
      artifact: null,
    };
  const traceRequest = {
    reservation: routes.artifact.reservation,
    records: r.records,
    maxWork: r.maximumTraceWork,
  };
  const trace = replayQShellRoundRobinTrace(traceRequest);
  const replay = verifyQShellRoundRobinTrace(traceRequest, trace, r.maximumTraceReplayWork);
  if (replay.status !== 'independently-verified-qshell-round-robin-trace')
    return {
      status: 'qshell-trace-planning-withheld' as const,
      routes,
      trace,
      replay,
      artifact: null,
    };
  return {
    status: 'verified-qshell-trace-planning-artifact' as const,
    routes,
    trace,
    replay,
    artifact: {
      reservation: routes.artifact.reservation,
      records: replay.certificate.records,
      hardwareExecuted: false as const,
      scope: 'finite-declared-decoder-service-trace-not-fpga-execution' as const,
    },
  };
}
