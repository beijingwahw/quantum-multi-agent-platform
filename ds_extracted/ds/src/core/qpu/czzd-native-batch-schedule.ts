import { createHash } from 'node:crypto';
import { compileCertifiedCzzdNativeArtifact } from './czzd-native-artifact.js';
import type { CzzdCertifiedInstanceResourcePlanRequest } from '../../research/czzd-certified-instance-resource-plan.js';
import { verifyCertifiedCzzdNativeArtifact } from './czzd-native-artifact-replay.js';
import { solveExactEventSchedule } from '../../research/exact-event-scheduling.js';
import {
  verifyEventDrivenSchedule,
  type EventDrivenOperation,
} from '../../research/event-driven-scheduling.js';
export interface CzzdNativeBatchScheduleRequest {
  readonly timebaseId: string;
  readonly jobs: ReadonlyArray<{
    readonly id: string;
    readonly deviceId: string;
    readonly physicalQubits: readonly [string, string, string];
    readonly exclusiveDeviceResources: readonly string[];
    readonly dependencies?: readonly string[];
    readonly priority?: number;
    readonly compilation: CzzdCertifiedInstanceResourcePlanRequest;
  }>;
  readonly maxArtifactVerifications: number;
  readonly maxSearchNodes: number;
  readonly deadlineTicks: number;
}
/** Compile and independently verify every artifact before bounded exact
 * multi-resource scheduling. Reserve all three physical qubits for the
 * complete nonpreemptive artifact, conservatively respecting residency and
 * special shared-qubit native parallel slots. No hardware is submitted. */
export function scheduleCertifiedCzzdNativeBatch(input: CzzdNativeBatchScheduleRequest) {
  const r = structuredClone(input),
    scope =
      'verified-nonpreemptive-CZZD-native-artifact-batch-exclusive-residency-scheduling' as const,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b,
    label = (x: string) => typeof x === 'string' && x.trim().length > 0;
  if (
    !label(r.timebaseId) ||
    !safe(r.jobs.length, 1, 12) ||
    !safe(r.maxArtifactVerifications, 1, 12) ||
    !safe(r.maxSearchNodes, 1, 100_000) ||
    !safe(r.deadlineTicks, 1, Number.MAX_SAFE_INTEGER)
  )
    throw new RangeError('Invalid native CZZD batch budget');
  const ids = new Set<string>();
  for (const j of r.jobs) {
    if (
      !label(j.id) ||
      ids.has(j.id) ||
      !label(j.deviceId) ||
      Array.from(j.physicalQubits).length !== 3 ||
      new Set(j.physicalQubits).size !== 3 ||
      j.physicalQubits.some((x) => !label(x)) ||
      j.exclusiveDeviceResources.length > 60 ||
      new Set(j.exclusiveDeviceResources).size !== j.exclusiveDeviceResources.length ||
      j.exclusiveDeviceResources.some((x) => !label(x)) ||
      (j.priority !== undefined && !Number.isSafeInteger(j.priority))
    )
      throw new RangeError('Invalid CZZD job binding');
    ids.add(j.id);
  }
  for (const j of r.jobs)
    if (j.dependencies?.some((x) => !ids.has(x)))
      throw new RangeError('Unknown CZZD job dependency');
  const keys = r.jobs.map((j) => JSON.stringify(j.compilation)),
    distinct = new Set(keys);
  if (distinct.size > r.maxArtifactVerifications)
    return { status: 'artifact-verification-budget-exhausted' as const, scope, certificate: null };
  type Artifact = NonNullable<ReturnType<typeof compileCertifiedCzzdNativeArtifact>['certificate']>;
  type Replay = NonNullable<ReturnType<typeof verifyCertifiedCzzdNativeArtifact>['certificate']>;
  const cache = new Map<string, { artifact: Artifact; replay: Replay }>(),
    ops: EventDrivenOperation[] = [],
    bindings: Array<{
      jobId: string;
      deviceId: string;
      physicalQubits: readonly string[];
      artifactDigest: string;
      resourceModelDigest: string;
    }> = [];
  for (const [i, j] of r.jobs.entries()) {
    const key = keys[i]!;
    let x = cache.get(key);
    if (x === undefined) {
      const p = compileCertifiedCzzdNativeArtifact(j.compilation);
      if (p.certificate === null)
        return { status: 'artifact-admission-withheld' as const, scope, certificate: null };
      const q = verifyCertifiedCzzdNativeArtifact(j.compilation, p);
      if (q.certificate === null)
        return { status: 'artifact-replay-withheld' as const, scope, certificate: null };
      x = { artifact: p.certificate, replay: q.certificate };
      cache.set(key, x);
    }
    const ticks = Number(x.artifact.totalDurationTicks);
    if (!safe(ticks, 1, Number.MAX_SAFE_INTEGER))
      throw new RangeError('Artifact duration must be positive safe integer ticks');
    const resources = [
      ...j.physicalQubits.map((q) => JSON.stringify([j.deviceId, 'qubit', q])),
      ...j.exclusiveDeviceResources.map((q) =>
        JSON.stringify([j.deviceId, 'exclusive-device-resource', q]),
      ),
    ];
    ops.push({
      id: j.id,
      durationCycles: ticks,
      resources,
      ...(j.dependencies === undefined ? {} : { dependencies: j.dependencies }),
      ...(j.priority === undefined ? {} : { priority: j.priority }),
    });
    bindings.push({
      jobId: j.id,
      deviceId: j.deviceId,
      physicalQubits: j.physicalQubits,
      artifactDigest: x.artifact.artifactDigest,
      resourceModelDigest: x.artifact.resourceModelDigest,
    });
  }
  const solved = solveExactEventSchedule({ operations: ops, maxNodes: r.maxSearchNodes }),
    verified = verifyEventDrivenSchedule(ops, solved.schedule);
  if (!verified.valid) throw new Error('Verified CZZD artifact schedule validation failed');
  const timeline = solved.schedule.scheduled.map((op) => {
    const i = r.jobs.findIndex((j) => j.id === op.id),
      x = cache.get(keys[i]!)!,
      slots = x.artifact.slots;
    let t = op.startCycle;
    const nativeSlots = slots.map((s) => {
      const start = t;
      t += s.durationTicks;
      return { id: s.id, startTick: start, endTick: t, kind: s.kind };
    });
    if (t !== op.endCycle)
      throw new Error('CZZD native slot timeline diverges from whole-artifact duration');
    return {
      id: op.id,
      artifactDigest: x.artifact.artifactDigest,
      startTick: op.startCycle,
      endTick: op.endCycle,
      nativeSlots,
    };
  });
  const meets = solved.schedule.makespanCycles <= r.deadlineTicks,
    status = meets
      ? ('verified-native-batch-deadline-admitted' as const)
      : solved.status === 'proven-optimal'
        ? ('proven-native-batch-deadline-infeasible-in-declared-model' as const)
        : ('native-batch-deadline-not-established' as const);
  return {
    status,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(
          JSON.stringify([r.timebaseId, bindings, ops, solved.problemDigest, r.deadlineTicks]),
        )
        .digest('hex'),
      timebaseId: r.timebaseId,
      bindings,
      artifactVerifications: cache.size,
      artifacts: [...cache.values()],
      schedule: solved,
      scheduleVerification: verified,
      slotTimelines: timeline,
      deadlineTicks: r.deadlineTicks,
      deadlineAdmitted: meets,
      optimalOnlyWithinDeclaredNonpreemptiveModel: solved.status === 'proven-optimal',
      executionSubmitted: false as const,
      hardwarePerformanceEstablished: false as const,
    },
  };
}
