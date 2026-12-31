import type {
  QShellTracePlanningArtifactRequest,
  compileQShellTracePlanningArtifact,
} from './qshell-trace-planning-artifact.js';
import { verifyQShellRoutePlanningArtifact } from './qshell-route-planning-artifact-replay.js';
import { verifyQShellRoundRobinTrace } from '../../research/qshell-round-robin-trace-replay.js';
export type QShellTracePlanningArtifactReport = ReturnType<
  typeof compileQShellTracePlanningArtifact
>;
export function verifyQShellTracePlanningArtifact(
  input: QShellTracePlanningArtifactRequest,
  claimed: QShellTracePlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    artifact: null,
  });
  if (!p.artifact) return { status: 'producer-withheld' as const, artifact: null };
  const routes = verifyQShellRoutePlanningArtifact(r.routes, p.routes);
  if (!routes.artifact) return mismatch('independent selected route reservation differs');
  const request = {
    reservation: routes.artifact.reservation,
    records: r.records,
    maxWork: r.maximumTraceWork,
  };
  const v = verifyQShellRoundRobinTrace(request, p.trace, r.maximumTraceReplayWork);
  if (
    v.status !== 'independently-verified-qshell-round-robin-trace' ||
    JSON.stringify(v) !== JSON.stringify(p.replay) ||
    !Object.is(p.status, 'verified-qshell-trace-planning-artifact') ||
    !Object.is(p.artifact.hardwareExecuted, false) ||
    !Object.is(p.artifact.scope, 'finite-declared-decoder-service-trace-not-fpga-execution') ||
    JSON.stringify(p.artifact.reservation) !== JSON.stringify(routes.artifact.reservation) ||
    JSON.stringify(p.artifact.records) !== JSON.stringify(v.certificate.records)
  )
    return mismatch('independent compiled finite trace differs');
  return {
    status: 'verified-qshell-trace-planning-artifact-replay' as const,
    artifact: { recordCount: v.certificate.records.length, hardwareExecuted: false as const },
  };
}
