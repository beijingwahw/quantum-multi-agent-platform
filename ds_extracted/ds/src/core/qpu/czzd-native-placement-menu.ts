import { createHash } from 'node:crypto';
import { compileCertifiedCzzdNativeArtifact } from './czzd-native-artifact.js';
import { verifyCertifiedCzzdNativeArtifact } from './czzd-native-artifact-replay.js';
import type { CzzdCertifiedInstanceResourcePlanRequest } from '../../research/czzd-certified-instance-resource-plan.js';
import { solveExactEventSchedule } from '../../research/exact-event-scheduling.js';
import {
  verifyEventDrivenSchedule,
  type EventDrivenOperation,
} from '../../research/event-driven-scheduling.js';
export interface CzzdNativePlacement {
  readonly id: string;
  readonly deviceId: string;
  readonly physicalQubits: readonly [string, string, string];
  readonly exclusiveDeviceResources: readonly string[];
  readonly compilation: CzzdCertifiedInstanceResourcePlanRequest;
}
export interface CzzdNativePlacementMenuRequest {
  readonly timebaseId: string;
  readonly jobs: ReadonlyArray<{
    readonly id: string;
    readonly dependencies?: readonly string[];
    readonly priority?: number;
    readonly placements: readonly CzzdNativePlacement[];
  }>;
  readonly maxArtifactVerifications: number;
  readonly maxPlacementCombinations: number;
  readonly maxSearchNodesPerCombination: number;
  readonly maxTotalSearchNodeReservation: number;
  readonly deadlineTicks: number;
}
/** Exact finite placement-menu scheduling: verify each distinct compilation
 * once, require all placements of a job to implement the same exact target,
 * and search every bounded exclusive-residency placement combination. An
 * unresolved candidate proof or incomplete exact search never proves optimum. */
export function selectCzzdNativePlacementMenu(input: CzzdNativePlacementMenuRequest) {
  const r = structuredClone(input),
    scope = 'exact-declared-CZZD-placement-menu-and-nonpreemptive-makespan-search' as const,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b,
    label = (x: string) => typeof x === 'string' && !!x.trim();
  if (
    !label(r.timebaseId) ||
    !safe(r.jobs.length, 1, 12) ||
    !safe(r.maxArtifactVerifications, 1, 32) ||
    !safe(r.maxPlacementCombinations, 1, 128) ||
    !safe(r.maxSearchNodesPerCombination, 1, 100_000) ||
    !safe(r.maxTotalSearchNodeReservation, 1, 10_000_000) ||
    !safe(r.deadlineTicks, 1, Number.MAX_SAFE_INTEGER)
  )
    throw new RangeError('Invalid CZZD placement search bounds');
  const jobs = new Set<string>();
  let combinations = 1;
  for (const j of r.jobs) {
    if (
      !label(j.id) ||
      jobs.has(j.id) ||
      j.placements.length < 1 ||
      j.placements.length > 16 ||
      (j.priority !== undefined && !Number.isSafeInteger(j.priority))
    )
      throw new RangeError('Invalid placement job');
    jobs.add(j.id);
    const ids = new Set<string>();
    for (const x of j.placements) {
      if (
        !label(x.id) ||
        ids.has(x.id) ||
        !label(x.deviceId) ||
        Array.from(x.physicalQubits).length !== 3 ||
        new Set(x.physicalQubits).size !== 3 ||
        x.physicalQubits.some((q) => !label(q)) ||
        x.exclusiveDeviceResources.length > 60 ||
        new Set(x.exclusiveDeviceResources).size !== x.exclusiveDeviceResources.length ||
        x.exclusiveDeviceResources.some((q) => !label(q))
      )
        throw new RangeError('Invalid CZZD placement binding');
      ids.add(x.id);
    }
    if (combinations > r.maxPlacementCombinations / j.placements.length)
      return {
        status: 'placement-combination-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    combinations *= j.placements.length;
  }
  for (const j of r.jobs)
    if (j.dependencies?.some((x) => !jobs.has(x)))
      throw new RangeError('Unknown placement predecessor');
  if (combinations * r.maxSearchNodesPerCombination > r.maxTotalSearchNodeReservation)
    return { status: 'placement-search-reservation-exhausted' as const, scope, certificate: null };
  const distinct = new Set(
    r.jobs.flatMap((j) => j.placements.map((p) => JSON.stringify(p.compilation))),
  );
  if (distinct.size > r.maxArtifactVerifications)
    return { status: 'artifact-verification-budget-exhausted' as const, scope, certificate: null };
  type A = NonNullable<ReturnType<typeof compileCertifiedCzzdNativeArtifact>['certificate']>;
  const cache = new Map<string, A>(),
    targets = new Map<string, string>();
  const bound = r.jobs.map((j) =>
    j.placements.map((p) => ({ p, key: JSON.stringify(p.compilation) })),
  );
  for (const [i, list] of bound.entries()) {
    const j = r.jobs[i]!;
    for (const x of list) {
      let a = cache.get(x.key);
      if (a === undefined) {
        const p = compileCertifiedCzzdNativeArtifact(x.p.compilation);
        if (p.certificate === null)
          return { status: 'placement-artifact-proof-withheld' as const, scope, certificate: null };
        const replay = verifyCertifiedCzzdNativeArtifact(x.p.compilation, p);
        if (replay.certificate === null)
          return {
            status: 'placement-artifact-replay-withheld' as const,
            scope,
            certificate: null,
          };
        a = p.certificate;
        cache.set(x.key, a);
      }
      const target = targets.get(j.id);
      if (target !== undefined && target !== a.targetDigest)
        throw new RangeError('Placements of one job must implement the same exact target');
      targets.set(j.id, a.targetDigest);
    }
  }
  type Row = {
    placementIds: readonly string[];
    artifactDigests: readonly string[];
    operations: readonly EventDrivenOperation[];
    schedule: ReturnType<typeof solveExactEventSchedule>;
  };
  const rows: Row[] = [],
    indices = Array<number>(r.jobs.length).fill(0);
  let best: Row | null = null,
    allOptimal = true,
    globalLower: bigint | null = null;
  for (let z = 0; z < combinations; z++) {
    const selected = bound.map((list, i) => list[indices[i]!]!),
      artifacts = selected.map((x) => cache.get(x.key)!),
      ops = selected.map((x, i) => {
        const j = r.jobs[i]!,
          dur = Number(artifacts[i]!.totalDurationTicks);
        if (!safe(dur, 1, Number.MAX_SAFE_INTEGER))
          throw new RangeError('Invalid artifact duration');
        return {
          id: j.id,
          durationCycles: dur,
          resources: [
            ...x.p.physicalQubits.map((q) => JSON.stringify([x.p.deviceId, 'qubit', q])),
            ...x.p.exclusiveDeviceResources.map((q) =>
              JSON.stringify([x.p.deviceId, 'exclusive-device-resource', q]),
            ),
          ],
          ...(j.dependencies === undefined ? {} : { dependencies: j.dependencies }),
          ...(j.priority === undefined ? {} : { priority: j.priority }),
        };
      }),
      schedule = solveExactEventSchedule({
        operations: ops,
        maxNodes: r.maxSearchNodesPerCombination,
      });
    if (!verifyEventDrivenSchedule(ops, schedule.schedule).valid)
      throw new Error('Placement schedule feasibility invariant');
    const row = {
      placementIds: selected.map((x) => x.p.id),
      artifactDigests: artifacts.map((a) => a.artifactDigest),
      operations: ops,
      schedule,
    };
    rows.push(row);
    allOptimal &&= schedule.status === 'proven-optimal';
    const lower = BigInt(schedule.lowerBoundCycles);
    if (globalLower === null || lower < globalLower) globalLower = lower;
    if (best === null || schedule.schedule.makespanCycles < best.schedule.schedule.makespanCycles)
      best = row;
    for (let i = indices.length - 1; i >= 0; i--) {
      indices[i] = indices[i]! + 1;
      if (indices[i]! < bound[i]!.length) break;
      indices[i] = 0;
    }
  }
  if (best === null || globalLower === null) throw new Error('Empty placement solution population');
  const makespan = best.schedule.schedule.makespanCycles,
    optimal = allOptimal || BigInt(makespan) === globalLower,
    meets = makespan <= r.deadlineTicks,
    status = meets
      ? optimal
        ? ('optimal-declared-placement-menu-deadline-admitted' as const)
        : ('feasible-placement-menu-with-unresolved-optimality' as const)
      : optimal
        ? ('proven-declared-placement-menu-deadline-infeasible' as const)
        : ('placement-menu-deadline-not-established' as const);
  return {
    status,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(
          JSON.stringify([
            r.timebaseId,
            [...targets],
            rows.map((x) => [
              x.placementIds,
              x.artifactDigests,
              x.schedule.problemDigest,
              x.schedule.status,
              x.schedule.schedule.makespanCycles,
            ]),
            r.deadlineTicks,
          ]),
        )
        .digest('hex'),
      rows,
      selected: best,
      artifactVerifications: cache.size,
      completePlacementCombinations: rows.length,
      lowerBoundTicks: globalLower.toString(),
      absoluteGapTicks: (BigInt(makespan) - globalLower).toString(),
      deadlineAdmitted: meets,
      optimalOnlyWithinDeclaredPlacementMenu: optimal,
      executionSubmitted: false as const,
      hardwarePerformanceEstablished: false as const,
    },
  };
}
