import type {
  QShellPhaseTracePlanningArtifactRequest,
  compileQShellPhaseTracePlanningArtifact,
} from './qshell-phase-trace-planning-artifact.js';
import { verifyQShellPhaseRoutePlanningArtifact } from './qshell-phase-route-planning-artifact-replay.js';
import { verifyQShellRoundRobinTrace } from '../../research/qshell-round-robin-trace-replay.js';
export type QShellPhaseTracePlanningArtifactReport = ReturnType<
  typeof compileQShellPhaseTracePlanningArtifact
>;
export function verifyQShellPhaseTracePlanningArtifact(
  input: QShellPhaseTracePlanningArtifactRequest,
  claimed: QShellPhaseTracePlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (n: number, l: number, h: number) => Number.isSafeInteger(n) && n >= l && n <= h;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    artifact: null,
  });
  if (
    !safe(r.maximumOverallTicks, 0, Number.MAX_SAFE_INTEGER) ||
    !safe(r.maximumTraceWorkPerPhase, 1, 2000000) ||
    !safe(r.maximumTraceReplayWorkPerPhase, 1, 20000000) ||
    r.phases.length !== r.routes.menu.phases.length ||
    r.phases.some(
      (x, i) =>
        x.id !== r.routes.menu.phases[i]!.id ||
        !safe(x.minimumDurationTicks, 0, Number.MAX_SAFE_INTEGER),
    )
  )
    throw new RangeError('Invalid bounded QShell phase trace replay');
  if (!p.artifact) return { status: 'producer-withheld' as const, artifact: null };
  const routeReplay = verifyQShellPhaseRoutePlanningArtifact(r.routes, p.routes);
  if (
    !routeReplay.artifact ||
    Object.is(p.routes.artifact, null) ||
    Object.is(p.routes.artifact, undefined)
  )
    return mismatch('independent route sequence differs');
  const a = p.artifact,
    selected = p.routes.artifact.phases;
  if (
    !Object.is(p.status, 'verified-qshell-phase-trace-planning-artifact') ||
    !Object.is(a.hardwareExecuted, false) ||
    !Object.is(a.scope, 'serial-declared-phase-setup-and-supplied-traces-not-hardware-execution') ||
    a.ledger.length !== r.phases.length
  )
    return mismatch('phase trace scope or population differs');
  let elapsed = 0n,
    totalRecords = 0;
  for (const [i, request] of r.phases.entries()) {
    const phase = selected[i]!,
      e = a.ledger[i]!;
    const replay = verifyQShellRoundRobinTrace(
      {
        reservation: phase.reservation,
        records: request.records,
        maxWork: r.maximumTraceWorkPerPhase,
      },
      e.trace,
      r.maximumTraceReplayWorkPerPhase,
    );
    if (
      replay.status !== 'independently-verified-qshell-round-robin-trace' ||
      JSON.stringify(replay) !== JSON.stringify(e.replay)
    )
      return mismatch('independent relative trace differs');
    const start = elapsed + BigInt(phase.setupFromPreviousTicks);
    const endpoints = [
      BigInt(request.minimumDurationTicks),
      ...replay.certificate.records.map((x) => BigInt(x.correctionReadyTick)),
    ];
    const duration = endpoints.reduce((a, b) => (a > b ? a : b));
    elapsed = start + duration;
    totalRecords += replay.certificate.records.length;
    if (
      e.id !== request.id ||
      e.setupBeforeTicks !== phase.setupFromPreviousTicks ||
      e.startTick !== String(start) ||
      e.endTick !== String(elapsed) ||
      e.recordCount !== replay.certificate.records.length ||
      elapsed > BigInt(r.maximumOverallTicks)
    )
      return mismatch('absolute serial phase time or cap differs');
  }
  if (a.totalElapsedTicks !== String(elapsed)) return mismatch('total elapsed tick ledger differs');
  return {
    status: 'verified-qshell-phase-trace-planning-artifact-replay' as const,
    artifact: {
      phaseCount: r.phases.length,
      totalRecords,
      totalElapsedTicks: String(elapsed),
      hardwareExecuted: false as const,
    },
  };
}
