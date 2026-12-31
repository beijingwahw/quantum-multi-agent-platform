import {
  compileQShellPhaseRoutePlanningArtifact,
  type QShellPhaseRoutePlanningArtifactRequest,
} from './qshell-phase-route-planning-artifact.js';
import {
  replayQShellRoundRobinTrace,
  type QShellTraceRecord,
} from '../../research/qshell-round-robin-trace.js';
import { verifyQShellRoundRobinTrace } from '../../research/qshell-round-robin-trace-replay.js';
export interface QShellPhaseTracePlanningArtifactRequest {
  readonly routes: QShellPhaseRoutePlanningArtifactRequest;
  readonly phases: ReadonlyArray<{
    readonly id: string;
    readonly records: readonly QShellTraceRecord[];
    readonly minimumDurationTicks: number;
  }>;
  readonly maximumTraceWorkPerPhase: number;
  readonly maximumTraceReplayWorkPerPhase: number;
  readonly maximumOverallTicks: number;
}
type Trace = ReturnType<typeof replayQShellRoundRobinTrace>;
type Replay = ReturnType<typeof verifyQShellRoundRobinTrace>;
export interface QShellPhaseTraceLedgerEntry {
  readonly id: string;
  readonly setupBeforeTicks: number;
  readonly startTick: string;
  readonly endTick: string;
  readonly recordCount: number;
  readonly trace: Trace;
  readonly replay: Replay;
}
/** Compose independently verified relative phase timelines with a declared
 * serial setup ledger. No claim beyond the supplied finite record population. */
export function compileQShellPhaseTracePlanningArtifact(
  input: QShellPhaseTracePlanningArtifactRequest,
) {
  const r = structuredClone(input),
    safe = (n: number, l: number, h: number) => Number.isSafeInteger(n) && n >= l && n <= h;
  if (
    !safe(r.maximumOverallTicks, 0, Number.MAX_SAFE_INTEGER) ||
    !safe(r.maximumTraceWorkPerPhase, 1, 2000000) ||
    !safe(r.maximumTraceReplayWorkPerPhase, 1, 20000000) ||
    r.phases.length !== r.routes.menu.phases.length ||
    r.phases.some(
      (p, i) =>
        p.id !== r.routes.menu.phases[i]!.id ||
        !safe(p.minimumDurationTicks, 0, Number.MAX_SAFE_INTEGER),
    )
  )
    throw new RangeError('Invalid bounded QShell phase trace planning request');
  const routes = compileQShellPhaseRoutePlanningArtifact(r.routes);
  const withheld = (reason: string) => ({
    status: 'qshell-phase-trace-plan-withheld' as const,
    reason,
    routes,
    artifact: null,
  });
  if (!routes.artifact) return withheld('verified phase routes absent');
  const ledger: QShellPhaseTraceLedgerEntry[] = [];
  let clock = 0n;
  for (const [i, p] of r.phases.entries()) {
    const chosen = routes.artifact.phases[i]!;
    const request = {
      reservation: chosen.reservation,
      records: p.records,
      maxWork: r.maximumTraceWorkPerPhase,
    };
    const trace = replayQShellRoundRobinTrace(request),
      replay = verifyQShellRoundRobinTrace(request, trace, r.maximumTraceReplayWorkPerPhase);
    if (replay.status !== 'independently-verified-qshell-round-robin-trace')
      return withheld('independent relative phase trace withheld');
    const duration = replay.certificate.records.reduce((max, x) => {
      const t = BigInt(x.correctionReadyTick);
      return t > max ? t : max;
    }, BigInt(p.minimumDurationTicks));
    const start = clock + BigInt(chosen.setupFromPreviousTicks),
      end = start + duration;
    if (end > BigInt(r.maximumOverallTicks))
      return withheld('declared complete elapsed tick cap exceeded');
    ledger.push({
      id: p.id,
      setupBeforeTicks: chosen.setupFromPreviousTicks,
      startTick: String(start),
      endTick: String(end),
      recordCount: replay.certificate.records.length,
      trace,
      replay,
    });
    clock = end;
  }
  return {
    status: 'verified-qshell-phase-trace-planning-artifact' as const,
    routes,
    artifact: {
      ledger,
      totalElapsedTicks: String(clock),
      hardwareExecuted: false as const,
      scope: 'serial-declared-phase-setup-and-supplied-traces-not-hardware-execution' as const,
    },
  };
}
