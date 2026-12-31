import { createHash } from 'node:crypto';
import {
  compilePackedDualSpinDecoderFeedbackArtifact,
  type PackedDualSpinDecoderFeedbackArtifactRequest,
} from './packed-dual-spin-decoder-feedback-artifact.js';
import {
  verifyPackedDualSpinDecoderFeedbackArtifact,
  type PackedDualSpinDecoderFeedbackArtifactReport,
} from './packed-dual-spin-decoder-feedback-artifact-replay.js';
import {
  optimizeFiniteFeedbackEngineScheduling,
  type FiniteFeedbackEngineSchedulingRequest,
} from '../../research/finite-feedback-engine-scheduling.js';
import { verifyFiniteFeedbackEngineScheduling } from '../../research/finite-feedback-engine-scheduling-replay.js';
export interface PackedDualSpinFeedbackEngineMenuRequest {
  readonly engines: FiniteFeedbackEngineSchedulingRequest['engines'];
  readonly tasks: ReadonlyArray<{
    readonly id: string;
    readonly feedback: PackedDualSpinDecoderFeedbackArtifactRequest;
    readonly eligibleEngineIds: readonly string[];
    /** Optional declared task-local cycle origin on shared controller clock. */
    readonly declaredTimeOriginTick?: number;
  }>;
  /** Maximum original tasks admitted for planning, not number of controller engines. */
  readonly maximumConcurrentJobs: number;
  readonly declaredEngineDispatchOverheadTicks: number;
  readonly maximumAggregateDeclaredWork: number;
  readonly maximumStates: number;
  readonly maximumTransitions: number;
  readonly maximumIndependentScheduleWork: number;
}
type Proof = {
  taskId: string;
  feedback: PackedDualSpinDecoderFeedbackArtifactReport;
  replay: ReturnType<typeof verifyPackedDualSpinDecoderFeedbackArtifact>;
};
type Row = {
  taskId: string;
  classification:
    | 'feedback-proof-withheld'
    | 'declared-risk-cap-not-certified'
    | 'standalone-declared-feedback-deadline-missed'
    | 'declared-engine-service-range-withheld'
    | 'verified-declared-feedback-job';
  job: FiniteFeedbackEngineSchedulingRequest['jobs'][number] | null;
};
/** Actual per-task verified declared CSS lookup feedback artifacts share a
 * bounded abstract nonpreemptive classical feedback engine model. Explicit
 * positive dispatch overhead is included in every admitted service. */
export function selectPackedDualSpinFeedbackEngineMenu(
  input: PackedDualSpinFeedbackEngineMenuRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-original-dual-spin-declared-risk-feedback-shared-engine-menu' as const,
    n = r.tasks.length,
    M = r.engines.length,
    safe = (x: number, min: number, max = Number.MAX_SAFE_INTEGER) =>
      Number.isSafeInteger(x) && x >= min && x <= max,
    id = (s: string) => typeof s === 'string' && s.trim().length > 0,
    engineIds = new Set(r.engines.map((x) => x.id));
  if (
    !safe(n, 1, 12) ||
    !safe(M, 1, 4) ||
    engineIds.size !== M ||
    new Set(r.tasks.map((t) => t.id)).size !== n ||
    r.engines.some((e) => !id(e.id) || !safe(e.availableTick, 0)) ||
    r.tasks.some(
      (t) =>
        !id(t.id) ||
        !safe(t.declaredTimeOriginTick ?? 0, 0) ||
        !t.eligibleEngineIds.length ||
        new Set(t.eligibleEngineIds).size !== t.eligibleEngineIds.length ||
        t.eligibleEngineIds.some((e) => !engineIds.has(e)),
    ) ||
    !safe(r.declaredEngineDispatchOverheadTicks, 1) ||
    !safe(r.maximumConcurrentJobs, 1, 12) ||
    !safe(r.maximumAggregateDeclaredWork, 1, 100000000000) ||
    !safe(r.maximumStates, 1, 1000000) ||
    !safe(r.maximumTransitions, 1, 10000000) ||
    !safe(r.maximumIndependentScheduleWork, 1, 10000000)
  )
    throw new RangeError('Invalid original declared shared feedback engine menu');
  let aggregate = 0;
  for (const task of r.tasks) {
    const f = task.feedback,
      b = f.risk.repeated,
      t = b.syndrome.timing,
      budgets = [
        b.maximumFaultWork,
        b.maximumIndependentFaultWork,
        b.maximumAggregateOrderWork,
        b.syndrome.maximumIndependentTimingWork,
        b.syndrome.maximumAbstractObservableWork,
        b.syndrome.maximumIndependentAbstractWork,
        t.maximumSearchWork,
        t.maximumIndependentReadoutWork,
        ...t.readouts.flatMap((x) => [
          x.maximumMatchingWork,
          x.maximumIndependentPlacementWork,
          x.placement.maximumWork,
        ]),
        f.risk.noise.maximumDecoderWork,
        f.risk.maximumIndependentDecoderWork,
        f.lookup.maximumDagWork,
      ];
    if (budgets.some((x) => !safe(x, 1, 100000000)))
      throw new RangeError('Invalid original declared feedback task work cap');
    aggregate += 3 * budgets.reduce((s, v) => s + v, 0);
  }
  if (aggregate > r.maximumAggregateDeclaredWork)
    throw new RangeError('Original aggregate declared feedback engine menu work exceeded');
  const proofs: Proof[] = [],
    rows: Row[] = [],
    jobs: Array<FiniteFeedbackEngineSchedulingRequest['jobs'][number]> = [];
  for (const task of r.tasks) {
    const feedback = compilePackedDualSpinDecoderFeedbackArtifact(task.feedback),
      replay = verifyPackedDualSpinDecoderFeedbackArtifact(task.feedback, feedback);
    proofs.push({ taskId: task.id, feedback, replay });
    if (!replay.certificate) {
      rows.push({ taskId: task.id, classification: 'feedback-proof-withheld', job: null });
      continue;
    }
    const a = replay.certificate.admission;
    if (!a.riskCapCertified) {
      rows.push({ taskId: task.id, classification: 'declared-risk-cap-not-certified', job: null });
      continue;
    }
    if (!a.declaredFeedbackDeadlineMet) {
      rows.push({
        taskId: task.id,
        classification: 'standalone-declared-feedback-deadline-missed',
        job: null,
      });
      continue;
    }
    const origin = BigInt(task.declaredTimeOriginTick ?? 0),
      ready = BigInt(a.recordAvailableTick) + origin,
      deadline = BigInt(task.feedback.latestDeclaredFeedbackCompleteTick) + origin,
      duration =
        BigInt(a.lookupTiming.worstCaseLookupTicks) + BigInt(r.declaredEngineDispatchOverheadTicks);
    if (
      ready > BigInt(Number.MAX_SAFE_INTEGER) ||
      deadline > BigInt(Number.MAX_SAFE_INTEGER) ||
      duration > BigInt(Number.MAX_SAFE_INTEGER)
    ) {
      rows.push({
        taskId: task.id,
        classification: 'declared-engine-service-range-withheld',
        job: null,
      });
      continue;
    }
    const job = {
      id: task.id,
      recordReadyTick: Number(ready),
      worstCaseServiceTicks: Number(duration),
      deadlineTick: Number(deadline),
      eligibleEngineIds: task.eligibleEngineIds,
    };
    jobs.push(job);
    rows.push({ taskId: task.id, classification: 'verified-declared-feedback-job', job });
  }
  const scheduleRequest = {
      engines: r.engines,
      jobs,
      maximumAdmittedJobs: r.maximumConcurrentJobs,
      maximumStates: r.maximumStates,
      maximumTransitions: r.maximumTransitions,
    },
    schedule = optimizeFiniteFeedbackEngineScheduling(scheduleRequest),
    scheduleReplay = verifyFiniteFeedbackEngineScheduling(
      scheduleRequest,
      schedule,
      r.maximumIndependentScheduleWork,
    );
  if (!scheduleReplay.certificate)
    return {
      status: 'dual-spin-feedback-engine-independent-schedule-withheld' as const,
      scope,
      certificate: null,
    };
  const e = scheduleReplay.certificate,
    selectedIds = new Set(e.selected.map((x) => x.jobId)),
    ledger = {
      selected: e.selected,
      originalAdmissionVector: r.tasks.map((t) => selectedIds.has(t.id)),
      admittedCount: e.admittedCount,
      makespanTick: e.makespanTick,
      sumCompletionTicks: e.sumCompletionTicks,
    },
    certificate = {
      proofs,
      rows,
      scheduleRequest,
      schedule,
      scheduleReplay,
      ledger,
      aggregateDeclaredWork: aggregate,
      optimalAmongVerifiedDeclaredFeedbackJobsEstablished: true as const,
      actualPhysicalLogicalFailureRateEstablished: false as const,
      actualPhysicalDecoderLatencyEstablished: false as const,
      physicalCoexecutionEstablished: false as const,
      hardwareExecuted: false as const,
    };
  return {
    status: 'verified-declared-dual-spin-feedback-engine-menu' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
