import { createHash } from 'node:crypto';
import { verifyPackedDualSpinDecoderFeedbackArtifact } from './packed-dual-spin-decoder-feedback-artifact-replay.js';
import { verifyFiniteFeedbackEngineScheduling } from '../../research/finite-feedback-engine-scheduling-replay.js';
import type { FiniteFeedbackEngineSchedulingRequest } from '../../research/finite-feedback-engine-scheduling.js';
import type {
  PackedDualSpinFeedbackEngineMenuRequest,
  selectPackedDualSpinFeedbackEngineMenu,
} from './packed-dual-spin-feedback-engine-menu.js';
export type PackedDualSpinFeedbackEngineMenuReport = ReturnType<
  typeof selectPackedDualSpinFeedbackEngineMenu
>;
export function verifyPackedDualSpinFeedbackEngineMenu(
  input: PackedDualSpinFeedbackEngineMenuRequest,
  claimed: PackedDualSpinFeedbackEngineMenuReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const n = r.tasks.length,
      M = r.engines.length,
      safe = (x: number, min: number, max = Number.MAX_SAFE_INTEGER) =>
        Number.isSafeInteger(x) && x >= min && x <= max,
      id = (s: string) => typeof s === 'string' && s.trim().length > 0,
      engineIds = new Set(r.engines.map((x) => x.id));
    if (
      !safe(n, 1, 12) ||
      !safe(M, 1, 4) ||
      c.proofs.length !== n ||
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
      return mismatch('Original shared feedback engine menu caps invalid');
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
        return mismatch('Original declared feedback task work cap invalid');
      aggregate += 3 * budgets.reduce((s, v) => s + v, 0);
    }
    if (aggregate > r.maximumAggregateDeclaredWork)
      return mismatch('Original aggregate declared feedback engine menu work exceeded');
    type Certificate = NonNullable<PackedDualSpinFeedbackEngineMenuReport['certificate']>;
    const proofs: Certificate['proofs'] = [],
      rows: Certificate['rows'] = [],
      jobs: Array<FiniteFeedbackEngineSchedulingRequest['jobs'][number]> = [];
    for (const [i, task] of r.tasks.entries()) {
      const q: Certificate['proofs'][number] = c.proofs[i]!,
        replay = verifyPackedDualSpinDecoderFeedbackArtifact(task.feedback, q.feedback);
      if (q.taskId !== task.id || JSON.stringify(replay) !== JSON.stringify(q.replay))
        return mismatch('Original ordered task feedback artifact differs');
      proofs.push({ taskId: task.id, feedback: q.feedback, replay });
      const a = replay.certificate?.admission;
      if (!a) {
        rows.push({ taskId: task.id, classification: 'feedback-proof-withheld', job: null });
        continue;
      }
      if (!a.riskCapCertified) {
        rows.push({
          taskId: task.id,
          classification: 'declared-risk-cap-not-certified',
          job: null,
        });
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
          BigInt(r.declaredEngineDispatchOverheadTicks) +
          BigInt(a.lookupTiming.worstCaseLookupTicks);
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
      rows.push({ taskId: task.id, classification: 'verified-declared-feedback-job', job });
      jobs.push(job);
    }
    const request = {
      engines: r.engines,
      jobs,
      maximumAdmittedJobs: r.maximumConcurrentJobs,
      maximumStates: r.maximumStates,
      maximumTransitions: r.maximumTransitions,
    };
    if (JSON.stringify(request) !== JSON.stringify(c.scheduleRequest))
      return mismatch('Original exact shared engine lookup workload differs');
    const scheduleReplay = verifyFiniteFeedbackEngineScheduling(
      request,
      c.schedule,
      r.maximumIndependentScheduleWork,
    );
    if (
      !scheduleReplay.certificate ||
      JSON.stringify(scheduleReplay) !== JSON.stringify(c.scheduleReplay)
    )
      return mismatch('Original independently verified shared engine schedule differs');
    const e = scheduleReplay.certificate,
      selected = new Set(e.selected.map((x) => x.jobId)),
      ledger = {
        selected: e.selected,
        originalAdmissionVector: r.tasks.map((t) => selected.has(t.id)),
        admittedCount: e.admittedCount,
        makespanTick: e.makespanTick,
        sumCompletionTicks: e.sumCompletionTicks,
      },
      expected = {
        proofs,
        rows,
        scheduleRequest: request,
        schedule: c.schedule,
        scheduleReplay,
        ledger,
        aggregateDeclaredWork: aggregate,
        optimalAmongVerifiedDeclaredFeedbackJobsEstablished: true as const,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        actualPhysicalDecoderLatencyEstablished: false as const,
        physicalCoexecutionEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'verified-declared-dual-spin-feedback-engine-menu') ||
      !Object.is(p.scope, 'finite-original-dual-spin-declared-risk-feedback-shared-engine-menu') ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original shared engine deadline/risk ledger or physical scope differs');
    return {
      status: 'independently-verified-declared-dual-spin-feedback-engine-menu' as const,
      certificate: {
        artifactDigest: digest,
        ledger,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        actualPhysicalDecoderLatencyEstablished: false as const,
        physicalCoexecutionEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
