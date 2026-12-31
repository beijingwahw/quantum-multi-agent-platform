import { createHash } from 'node:crypto';
import { verifyPackedSpinRailPlacement } from './packed-spin-rail-placement-replay.js';
import type {
  PackedSpinRailReadoutRequest,
  optimizePackedSpinRailReadout,
} from './packed-spin-rail-readout.js';
export type PackedSpinRailReadoutReport = ReturnType<typeof optimizePackedSpinRailReadout>;
export interface PackedSpinRailReadoutVerifiedCertificate {
  stops: number[];
  assignments: NonNullable<PackedSpinRailReadoutReport['certificate']>['assignments'];
  totalTravel: number;
  artifactDigest: string;
  hardwareExecuted: false;
}

/** Independently solve the sensor readout assignment using disjoint
 * subset-state reachability for each offset sequence, not augmenting paths. */
export function verifyPackedSpinRailReadout(
  input: PackedSpinRailReadoutRequest,
  claimed: PackedSpinRailReadoutReport,
  maxIndependentWork: number,
): {
  status: string;
  reason?: string;
  certificate: PackedSpinRailReadoutVerifiedCertificate | null;
} {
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
    const safe = (x: number, min: number, max: number) =>
      Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(r.eligibleReadoutOffsets.length, 1, 16) ||
      new Set(r.eligibleReadoutOffsets).size !== r.eligibleReadoutOffsets.length ||
      r.eligibleReadoutOffsets.some((x) => !safe(x, -32, 32)) ||
      !safe(r.initialOffset, -32, 32) ||
      !safe(r.sensorWindowPitch, 1, 16) ||
      !safe(r.availableSensorWindows.length, 1, 32) ||
      new Set(r.availableSensorWindows).size !== r.availableSensorWindows.length ||
      r.availableSensorWindows.some((x) => !safe(x, -32, 32)) ||
      !safe(r.capacityPerWindowPerStop, 1, 8) ||
      !safe(r.maximumStops, 1, 8) ||
      !safe(r.maximumSequences, 1, 1000000) ||
      !safe(r.maximumMatchingWork, 1, 100000000) ||
      !safe(r.maximumIndependentPlacementWork, 1, 100000000) ||
      !safe(maxIndependentWork, 1, 100000000)
    )
      return mismatch('Original bounded sensor stop model invalid');
    const replay = verifyPackedSpinRailPlacement(
      r.placement,
      c.placementProof,
      r.maximumIndependentPlacementWork,
    );
    if (!replay.certificate || JSON.stringify(replay) !== JSON.stringify(c.placementReplay))
      return mismatch('Original packed placement optimum replay differs');
    const placement = replay.certificate.placement,
      ri = r.placement.conveyorRails.findIndex((x) => x.id === r.conveyorRailId),
      rail = r.placement.conveyorRails[ri],
      extent = placement.railSpans[ri];
    if (
      !rail ||
      !extent ||
      r.initialOffset < extent.minimumOffset ||
      r.initialOffset > extent.maximumOffset ||
      r.eligibleReadoutOffsets.some((x) => x < extent.minimumOffset || x > extent.maximumOffset)
    )
      return mismatch('Original sensor offset outside certified swept extent');
    const slots = placement.checkSlots[ri]!,
      full = (1 << slots.length) - 1,
      sensors = new Set(r.availableSensorWindows),
      offsets = [...r.eligibleReadoutOffsets].sort((a, b) => a - b);
    let work = 0,
      examined = 0;
    const spend = (n = 1) => {
      work += n;
      if (work > maxIndependentWork) throw new Error('independent-packed-readout-work-withheld');
    };
    const allowed = new Map<number, number[]>();
    for (const offset of offsets) {
      const subsets = [];
      for (let mask = 0; mask <= full; mask++) {
        spend();
        const loads = new Map<number, number>();
        let legal = true;
        for (let i = 0; i < slots.length; i++)
          if (mask & (1 << i)) {
            spend();
            const window = Math.floor((slots[i]! + offset) / r.sensorWindowPitch),
              count = (loads.get(window) ?? 0) + 1;
            if (!sensors.has(window) || count > r.capacityPerWindowPerStop) {
              legal = false;
              break;
            }
            loads.set(window, count);
          }
        if (legal) subsets.push(mask);
      }
      allowed.set(offset, subsets);
    }
    const feasible = (plan: readonly number[]) => {
      let reachable = new Set<number>([0]);
      for (const offset of plan) {
        const next = new Set<number>();
        for (const used of reachable)
          for (const add of allowed.get(offset)!) {
            spend();
            if ((used & add) === 0) next.add(used | add);
          }
        reachable = next;
      }
      return reachable.has(full);
    };
    const travel = (plan: readonly number[]) =>
      Math.abs(plan[0]! - r.initialOffset) +
      plan.slice(1).reduce((s, x, i) => s + Math.abs(x - plan[i]!), 0) +
      Math.abs(plan[plan.length - 1]!);
    let best: number[] | null = null,
      bestTravel = Infinity;
    for (let k = 1; k <= r.maximumStops; k++) {
      const total = BigInt(offsets.length) ** BigInt(k);
      if (total > BigInt(r.maximumSequences - examined))
        return mismatch('Original claimed optimum would exceed declared sequence census cap');
      for (let counter = 0; counter < Number(total); counter++) {
        spend();
        examined++;
        let ix = counter;
        const plan = Array<number>(k).fill(0);
        for (let j = k - 1; j >= 0; j--) {
          plan[j] = offsets[ix % offsets.length]!;
          ix = Math.floor(ix / offsets.length);
        }
        if (feasible(plan) && travel(plan) < bestTravel) {
          best = plan;
          bestTravel = travel(plan);
        }
      }
      if (best) break;
    }
    if (
      !best ||
      JSON.stringify(best) !== JSON.stringify(c.stops) ||
      c.totalTravel !== bestTravel ||
      c.examinedSequences !== examined
    )
      return mismatch('Original exact minimum stop/travel sequence differs');
    const unique = new Set<string>();
    if (
      c.assignments.length !== slots.length ||
      new Set(c.assignments.map((x) => x.checkId)).size !== slots.length
    )
      return mismatch('Original sensor assignment does not cover all checks exactly once');
    for (const assignment of c.assignments) {
      const i = rail.checkIds.indexOf(assignment.checkId);
      if (
        i < 0 ||
        !safe(assignment.stopIndex, 0, best.length - 1) ||
        assignment.offset !== best[assignment.stopIndex] ||
        assignment.sensorWindow !==
          Math.floor((slots[i]! + assignment.offset) / r.sensorWindowPitch) ||
        !sensors.has(assignment.sensorWindow) ||
        !safe(assignment.capacitySlot, 0, r.capacityPerWindowPerStop - 1)
      )
        return mismatch('Original physical sensor slot assignment incompatible');
      const key = JSON.stringify([
        assignment.stopIndex,
        assignment.sensorWindow,
        assignment.capacitySlot,
      ]);
      if (unique.has(key)) return mismatch('Original sensor capacity slot reused');
      unique.add(key);
    }
    const minimum = { offsets: c.stops, assignments: c.assignments, travel: c.totalTravel },
      digest = createHash('sha256')
        .update(JSON.stringify([r, replay.certificate.artifactDigest, minimum, examined]))
        .digest('hex');
    if (
      !Object.is(p.status, 'certified-optimal-declared-packed-spin-readout') ||
      !Object.is(p.scope, 'finite-packed-spin-conveyor-readout-stop-and-sensor-matching') ||
      JSON.stringify([c.artifactDigest, c.globalTimingOptimumEstablished, c.hardwareExecuted]) !==
        JSON.stringify([digest, false, false])
    )
      return mismatch('Original sensor assignment digest or scope differs');
    return {
      status: 'verified-optimal-declared-packed-spin-readout' as const,
      certificate: {
        stops: best,
        assignments: c.assignments,
        totalTravel: bestTravel,
        artifactDigest: digest,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    if (error instanceof Error && error.message === 'independent-packed-readout-work-withheld')
      return { status: 'independent-packed-readout-work-withheld' as const, certificate: null };
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
