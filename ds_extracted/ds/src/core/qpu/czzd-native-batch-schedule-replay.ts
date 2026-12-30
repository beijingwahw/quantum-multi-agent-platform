import { createHash } from 'node:crypto';
import { verifyCertifiedCzzdNativeArtifact } from './czzd-native-artifact-replay.js';
import { solveExactEventSchedule } from '../../research/exact-event-scheduling.js';
import {
  verifyEventDrivenSchedule,
  type EventDrivenOperation,
} from '../../research/event-driven-scheduling.js';
import type {
  scheduleCertifiedCzzdNativeBatch,
  CzzdNativeBatchScheduleRequest,
} from './czzd-native-batch-schedule.js';
export type CzzdNativeBatchScheduleReport = ReturnType<typeof scheduleCertifiedCzzdNativeBatch>;
/** Independently reconstruct all physical residency resources and native
 * slot timelines from the original jobs, independently verify feasibility,
 * and recompute the declared bounded exact optimality classification. */
export function verifyCertifiedCzzdNativeBatchSchedule(
  input: CzzdNativeBatchScheduleRequest,
  claimed: CzzdNativeBatchScheduleReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope = 'independent-native-artifact-batch-resource-and-timeline-feasibility-replay' as const;
  if (p.certificate === null)
    return { status: 'producer-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      scope,
      reason,
      certificate: null,
    }),
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b,
    label = (x: string) => typeof x === 'string' && !!x.trim();
  if (
    !label(r.timebaseId) ||
    !safe(r.jobs.length, 1, 12) ||
    !safe(r.maxArtifactVerifications, 1, 12) ||
    !safe(r.maxSearchNodes, 1, 100_000) ||
    !safe(r.deadlineTicks, 1, Number.MAX_SAFE_INTEGER)
  )
    throw new RangeError('Invalid CZZD native batch replay request');
  const seen = new Set<string>();
  for (const j of r.jobs) {
    if (
      !label(j.id) ||
      seen.has(j.id) ||
      !label(j.deviceId) ||
      Array.from(j.physicalQubits).length !== 3 ||
      new Set(j.physicalQubits).size !== 3 ||
      j.physicalQubits.some((x) => !label(x)) ||
      j.exclusiveDeviceResources.length > 60 ||
      new Set(j.exclusiveDeviceResources).size !== j.exclusiveDeviceResources.length ||
      j.exclusiveDeviceResources.some((x) => !label(x)) ||
      (j.priority !== undefined && !Number.isSafeInteger(j.priority))
    )
      throw new RangeError('Invalid job scope');
    seen.add(j.id);
  }
  for (const j of r.jobs)
    if (j.dependencies?.some((x) => !seen.has(x))) throw new RangeError('Unknown dependency');
  const keys = r.jobs.map((j) => JSON.stringify(j.compilation)),
    unique = [...new Set(keys)];
  if (
    unique.length > r.maxArtifactVerifications ||
    unique.length !== c.artifacts.length ||
    c.artifactVerifications !== unique.length
  )
    return mismatch('complete artifact population or verification budget differs');
  const verified = unique.map((key, i) => {
    const j = r.jobs[keys.indexOf(key)]!,
      a = c.artifacts[i]!,
      proof = {
        status: 'compiled-certified-native-CZZD-artifact' as const,
        scope:
          'verified-CZZD-core-native-compiler-artifact-with-declared-resource-admission-not-execution' as const,
        certificate: a.artifact,
      };
    return verifyCertifiedCzzdNativeArtifact(j.compilation, proof);
  });
  if (verified.some((x) => x.certificate === null))
    return { status: 'artifact-replay-withheld' as const, scope, certificate: null };
  const ops: EventDrivenOperation[] = [],
    bindings: Array<{
      jobId: string;
      deviceId: string;
      physicalQubits: readonly string[];
      artifactDigest: string;
      resourceModelDigest: string;
    }> = [];
  for (const [i, j] of r.jobs.entries()) {
    const a = c.artifacts[unique.indexOf(keys[i]!)]!,
      replay = verified[unique.indexOf(keys[i]!)]!.certificate!;
    if (JSON.stringify(a.replay) !== JSON.stringify(replay))
      return mismatch('transmitted artifact replay differs');
    const duration = Number(a.artifact.totalDurationTicks);
    if (!safe(duration, 1, Number.MAX_SAFE_INTEGER))
      throw new RangeError('Invalid artifact duration');
    const resources = [
      ...j.physicalQubits.map((q) => JSON.stringify([j.deviceId, 'qubit', q])),
      ...j.exclusiveDeviceResources.map((q) =>
        JSON.stringify([j.deviceId, 'exclusive-device-resource', q]),
      ),
    ];
    ops.push({
      id: j.id,
      durationCycles: duration,
      resources,
      ...(j.dependencies === undefined ? {} : { dependencies: j.dependencies }),
      ...(j.priority === undefined ? {} : { priority: j.priority }),
    });
    bindings.push({
      jobId: j.id,
      deviceId: j.deviceId,
      physicalQubits: j.physicalQubits,
      artifactDigest: a.artifact.artifactDigest,
      resourceModelDigest: a.artifact.resourceModelDigest,
    });
  }
  const feasible = verifyEventDrivenSchedule(ops, c.schedule.schedule);
  if (!feasible.valid) return mismatch('native residency overlap, duration or precedence');
  const solved = solveExactEventSchedule({ operations: ops, maxNodes: r.maxSearchNodes });
  if (
    JSON.stringify(solved) !== JSON.stringify(c.schedule) ||
    JSON.stringify(feasible) !== JSON.stringify(c.scheduleVerification)
  )
    return mismatch('bounded exact schedule recomputation differs');
  const timeline = c.schedule.schedule.scheduled.map((job) => {
      const i = r.jobs.findIndex((x) => x.id === job.id),
        a = c.artifacts[unique.indexOf(keys[i]!)]!.artifact;
      let t = job.startCycle;
      const nativeSlots = a.slots.map((s) => {
        const start = t;
        t += s.durationTicks;
        return { id: s.id, startTick: start, endTick: t, kind: s.kind };
      });
      if (t !== job.endCycle) throw new Error('Native slot timeline mismatch');
      return {
        id: job.id,
        artifactDigest: a.artifactDigest,
        startTick: job.startCycle,
        endTick: job.endCycle,
        nativeSlots,
      };
    }),
    meets = solved.schedule.makespanCycles <= r.deadlineTicks,
    status = meets
      ? 'verified-native-batch-deadline-admitted'
      : solved.status === 'proven-optimal'
        ? 'proven-native-batch-deadline-infeasible-in-declared-model'
        : 'native-batch-deadline-not-established',
    digest = createHash('sha256')
      .update(JSON.stringify([r.timebaseId, bindings, ops, solved.problemDigest, r.deadlineTicks]))
      .digest('hex');
  if (
    p.status !== status ||
    c.modelDigest !== digest ||
    c.timebaseId !== r.timebaseId ||
    JSON.stringify(c.bindings) !== JSON.stringify(bindings) ||
    JSON.stringify(c.slotTimelines) !== JSON.stringify(timeline) ||
    c.deadlineTicks !== r.deadlineTicks ||
    c.deadlineAdmitted !== meets ||
    c.optimalOnlyWithinDeclaredNonpreemptiveModel !== (solved.status === 'proven-optimal') ||
    JSON.stringify([c.executionSubmitted, c.hardwarePerformanceEstablished]) !==
      JSON.stringify([false, false])
  )
    return mismatch('resource binding, timeline, deadline or scope differs');
  return {
    status: 'verified-native-artifact-batch-schedule' as const,
    scope,
    certificate: {
      modelDigest: digest,
      makespanTicks: solved.schedule.makespanCycles,
      deadlineAdmitted: meets,
      independentFeasibilityEstablished: true as const,
      boundedOptimalityRecomputed: solved.status === 'proven-optimal',
      executionSubmitted: false as const,
    },
  };
}
