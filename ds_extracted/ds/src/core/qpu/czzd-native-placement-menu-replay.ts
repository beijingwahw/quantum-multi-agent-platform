import { createHash } from 'node:crypto';
import { compileCertifiedCzzdNativeArtifact } from './czzd-native-artifact.js';
import { verifyCertifiedCzzdNativeArtifact } from './czzd-native-artifact-replay.js';
import { solveExactEventSchedule } from '../../research/exact-event-scheduling.js';
import {
  verifyEventDrivenSchedule,
  type EventDrivenOperation,
} from '../../research/event-driven-scheduling.js';
import type {
  selectCzzdNativePlacementMenu,
  CzzdNativePlacementMenuRequest,
} from './czzd-native-placement-menu.js';
export type CzzdNativePlacementMenuReport = ReturnType<typeof selectCzzdNativePlacementMenu>;
/** Independently enumerate placements by recursive Cartesian traversal,
 * reconstruct verified resource operations, check all feasible schedules,
 * and recompute the bounded makespan classification and exact menu minimum. */
export function verifyCzzdNativePlacementMenu(
  input: CzzdNativePlacementMenuRequest,
  claimed: CzzdNativePlacementMenuReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope =
      'independent-complete-declared-CZZD-placement-menu-resource-feasibility-and-selection-replay' as const;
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
    !safe(r.maxArtifactVerifications, 1, 32) ||
    !safe(r.maxPlacementCombinations, 1, 128) ||
    !safe(r.maxSearchNodesPerCombination, 1, 100_000) ||
    !safe(r.maxTotalSearchNodeReservation, 1, 10_000_000) ||
    !safe(r.deadlineTicks, 1, Number.MAX_SAFE_INTEGER)
  )
    throw new RangeError('Invalid placement menu replay');
  const ids = new Set<string>();
  let combinations = 1;
  for (const j of r.jobs) {
    if (
      !label(j.id) ||
      ids.has(j.id) ||
      j.placements.length < 1 ||
      j.placements.length > 16 ||
      (j.priority !== undefined && !Number.isSafeInteger(j.priority))
    )
      throw new RangeError('Invalid placement job');
    ids.add(j.id);
    const seen = new Set<string>();
    for (const x of j.placements) {
      if (
        !label(x.id) ||
        seen.has(x.id) ||
        !label(x.deviceId) ||
        Array.from(x.physicalQubits).length !== 3 ||
        new Set(x.physicalQubits).size !== 3 ||
        x.physicalQubits.some((q) => !label(q)) ||
        x.exclusiveDeviceResources.length > 60 ||
        new Set(x.exclusiveDeviceResources).size !== x.exclusiveDeviceResources.length ||
        x.exclusiveDeviceResources.some((q) => !label(q))
      )
        throw new RangeError('Invalid placement binding');
      seen.add(x.id);
    }
    if (combinations > r.maxPlacementCombinations / j.placements.length)
      return mismatch('claimed complete menu exceeds declared population budget');
    combinations *= j.placements.length;
  }
  for (const j of r.jobs)
    if (j.dependencies?.some((x) => !ids.has(x))) throw new RangeError('Unknown predecessor');
  if (
    combinations * r.maxSearchNodesPerCombination > r.maxTotalSearchNodeReservation ||
    c.rows.length !== combinations
  )
    return mismatch('claimed complete placement population differs');
  const distinct = new Set(
    r.jobs.flatMap((j) => j.placements.map((x) => JSON.stringify(x.compilation))),
  );
  if (distinct.size > r.maxArtifactVerifications || c.artifactVerifications !== distinct.size)
    return mismatch('artifact proof population differs');
  type Artifact = NonNullable<ReturnType<typeof compileCertifiedCzzdNativeArtifact>['certificate']>;
  const cache = new Map<string, Artifact>(),
    targets = new Map<string, string>();
  for (const j of r.jobs)
    for (const x of j.placements) {
      const key = JSON.stringify(x.compilation);
      let a = cache.get(key);
      if (!a) {
        const p = compileCertifiedCzzdNativeArtifact(x.compilation);
        if (
          p.certificate === null ||
          verifyCertifiedCzzdNativeArtifact(x.compilation, p).certificate === null
        )
          return { status: 'artifact-replay-withheld' as const, scope, certificate: null };
        a = p.certificate;
        cache.set(key, a);
      }
      const old = targets.get(j.id);
      if (old !== undefined && old !== a.targetDigest) return mismatch('unmatched job targets');
      targets.set(j.id, a.targetDigest);
    }
  type Row = (typeof c.rows)[number];
  const rows: Row[] = [];
  const state: { bad: boolean; best: Row | null; lower: bigint | null; allOptimal: boolean } = {
    bad: false,
    best: null,
    lower: null,
    allOptimal: true,
  };
  function branch(
    i: number,
    placementIds: readonly string[],
    artifactDigests: readonly string[],
    operations: readonly EventDrivenOperation[],
  ) {
    if (state.bad) return;
    if (i < r.jobs.length) {
      const j = r.jobs[i]!;
      for (const x of j.placements) {
        const a = cache.get(JSON.stringify(x.compilation))!,
          duration = Number(a.totalDurationTicks),
          resources = [
            ...x.physicalQubits.map((q) => JSON.stringify([x.deviceId, 'qubit', q])),
            ...x.exclusiveDeviceResources.map((q) =>
              JSON.stringify([x.deviceId, 'exclusive-device-resource', q]),
            ),
          ];
        if (!safe(duration, 1, Number.MAX_SAFE_INTEGER))
          throw new RangeError('Invalid artifact duration');
        branch(
          i + 1,
          [...placementIds, x.id],
          [...artifactDigests, a.artifactDigest],
          [
            ...operations,
            {
              id: j.id,
              durationCycles: duration,
              resources,
              ...(j.dependencies === undefined ? {} : { dependencies: j.dependencies }),
              ...(j.priority === undefined ? {} : { priority: j.priority }),
            },
          ],
        );
      }
      return;
    }
    const row = c.rows[rows.length];
    if (
      row === undefined ||
      JSON.stringify(row.placementIds) !== JSON.stringify(placementIds) ||
      JSON.stringify(row.artifactDigests) !== JSON.stringify(artifactDigests) ||
      JSON.stringify(row.operations) !== JSON.stringify(operations) ||
      !verifyEventDrivenSchedule(operations, row.schedule.schedule).valid
    ) {
      state.bad = true;
      return;
    }
    const replay = solveExactEventSchedule({
      operations,
      maxNodes: r.maxSearchNodesPerCombination,
    });
    if (JSON.stringify(replay) !== JSON.stringify(row.schedule)) {
      state.bad = true;
      return;
    }
    rows.push(row);
    state.allOptimal &&= replay.status === 'proven-optimal';
    const lb = BigInt(replay.lowerBoundCycles);
    if (state.lower === null || lb < state.lower) state.lower = lb;
    if (
      state.best === null ||
      replay.schedule.makespanCycles < state.best.schedule.schedule.makespanCycles
    )
      state.best = row;
  }
  branch(0, [], [], []);
  if (state.bad || rows.length !== combinations || state.best === null || state.lower === null)
    return mismatch('placement row order, operations or schedule differs');
  const selected: Row = state.best,
    globalLower: bigint = state.lower,
    makespan = selected.schedule.schedule.makespanCycles,
    optimal = state.allOptimal || BigInt(makespan) === globalLower,
    meets = makespan <= r.deadlineTicks,
    status = meets
      ? optimal
        ? 'optimal-declared-placement-menu-deadline-admitted'
        : 'feasible-placement-menu-with-unresolved-optimality'
      : optimal
        ? 'proven-declared-placement-menu-deadline-infeasible'
        : 'placement-menu-deadline-not-established',
    digest = createHash('sha256')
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
      .digest('hex');
  if (
    p.status !== status ||
    c.modelDigest !== digest ||
    JSON.stringify(c.selected) !== JSON.stringify(selected) ||
    c.completePlacementCombinations !== combinations ||
    c.lowerBoundTicks !== globalLower.toString() ||
    c.absoluteGapTicks !== (BigInt(makespan) - globalLower).toString() ||
    c.deadlineAdmitted !== meets ||
    c.optimalOnlyWithinDeclaredPlacementMenu !== optimal ||
    JSON.stringify([c.executionSubmitted, c.hardwarePerformanceEstablished]) !==
      JSON.stringify([false, false])
  )
    return mismatch('placement menu selection, gap or scope differs');
  return {
    status: 'verified-complete-native-CZZD-placement-menu' as const,
    scope,
    certificate: {
      modelDigest: digest,
      completePlacementCombinations: combinations,
      independentFeasibilityEstablished: true as const,
      optimalClassificationRecomputed: optimal,
      executionSubmitted: false as const,
    },
  };
}
