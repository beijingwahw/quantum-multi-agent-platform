import { createHash } from 'node:crypto';
import {
  optimizePackedSpinRailPlacement,
  type PackedSpinRailPlacementRequest,
} from './packed-spin-rail-placement.js';
import { verifyPackedSpinRailPlacement } from './packed-spin-rail-placement-replay.js';
export interface PackedSpinRailReadoutRequest {
  readonly placement: PackedSpinRailPlacementRequest;
  readonly conveyorRailId: string;
  readonly initialOffset: number;
  readonly eligibleReadoutOffsets: readonly number[];
  readonly sensorWindowPitch: number;
  readonly availableSensorWindows: readonly number[];
  readonly capacityPerWindowPerStop: number;
  readonly maximumStops: number;
  readonly maximumSequences: number;
  readonly maximumMatchingWork: number;
  readonly maximumIndependentPlacementWork: number;
}
type ReadoutAssignment = {
  checkId: string;
  stopIndex: number;
  offset: number;
  sensorWindow: number;
  capacitySlot: number;
};
/** Exact minimum readout stops and then total displacement travel in a
 * declared finite eligible-offset class. Each stop/window has explicit capacity. */
export function optimizePackedSpinRailReadout(input: PackedSpinRailReadoutRequest) {
  const r = structuredClone(input),
    scope = 'finite-packed-spin-conveyor-readout-stop-and-sensor-matching' as const;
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
    !safe(r.maximumIndependentPlacementWork, 1, 100000000)
  )
    throw new RangeError('Invalid bounded packed conveyor sensor readout');
  const placementProof = optimizePackedSpinRailPlacement(r.placement),
    placementReplay = verifyPackedSpinRailPlacement(
      r.placement,
      placementProof,
      r.maximumIndependentPlacementWork,
    );
  if (!placementReplay.certificate || !placementProof.certificate)
    return { status: 'packed-spin-readout-placement-withheld' as const, scope, certificate: null };
  const placement = placementReplay.certificate.placement,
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
    throw new RangeError('Original readout offsets exceed certified swept placement');
  const offsets = [...r.eligibleReadoutOffsets].sort((a, b) => a - b),
    sensors = [...r.availableSensorWindows].sort((a, b) => a - b),
    slots = placement.checkSlots[ri]!;
  let work = 0,
    examined = 0;
  const spend = (n = 1) => {
    work += n;
    if (work > r.maximumMatchingWork) throw new Error('packed-spin-readout-matching-work-withheld');
  };
  const match = (plan: readonly number[]) => {
    const places = plan.flatMap((offset, stopIndex) =>
      sensors.flatMap((sensorWindow) =>
        Array.from({ length: r.capacityPerWindowPerStop }, (_, capacitySlot) => ({
          offset,
          stopIndex,
          sensorWindow,
          capacitySlot,
        })),
      ),
    );
    const adjacency = slots.map((slot) =>
      places.flatMap((place, i) => {
        spend();
        return Math.floor((slot + place.offset) / r.sensorWindowPitch) === place.sensorWindow
          ? [i]
          : [];
      }),
    );
    const owner = Array<number>(places.length).fill(-1);
    const augment = (q: number, seen: Set<number>): boolean => {
      for (const place of adjacency[q]!) {
        spend();
        if (seen.has(place)) continue;
        seen.add(place);
        const old = owner[place]!;
        if (old < 0 || augment(old, seen)) {
          owner[place] = q;
          return true;
        }
      }
      return false;
    };
    for (let i = 0; i < slots.length; i++) if (!augment(i, new Set())) return null;
    const assignments: ReadoutAssignment[] = rail.checkIds.map((checkId, i) => ({
      checkId,
      ...places[owner.indexOf(i)]!,
    }));
    return assignments;
  };
  const travel = (plan: readonly number[]) =>
    plan.reduce((sum, x, i) => sum + Math.abs(x - (i ? plan[i - 1]! : r.initialOffset)), 0) +
    Math.abs(plan[plan.length - 1]!);
  try {
    let minimum: { offsets: number[]; assignments: ReadoutAssignment[]; travel: number } | null =
      null;
    for (let k = 1; k <= r.maximumStops; k++) {
      const level: {
        best: { offsets: number[]; assignments: ReadoutAssignment[]; travel: number } | null;
      } = { best: null };
      const visit = (plan: number[]) => {
        if (plan.length < k) {
          for (const x of offsets) visit([...plan, x]);
          return;
        }
        if (++examined > r.maximumSequences)
          throw new Error('packed-spin-readout-sequence-work-withheld');
        spend();
        const assignments = match(plan);
        if (assignments) {
          const t = travel(plan);
          if (!level.best || t < level.best.travel)
            level.best = { offsets: plan, assignments, travel: t };
        }
      };
      visit([]);
      if (level.best) {
        minimum = level.best;
        break;
      }
    }
    if (!minimum)
      return { status: 'no-declared-packed-spin-readout-plan' as const, scope, certificate: null };
    const digest = createHash('sha256')
      .update(JSON.stringify([r, placementReplay.certificate.artifactDigest, minimum, examined]))
      .digest('hex');
    return {
      status: 'certified-optimal-declared-packed-spin-readout' as const,
      scope,
      producerDiagnostics: { matchingWork: work },
      certificate: {
        placementProof,
        placementReplay,
        stops: minimum.offsets,
        assignments: minimum.assignments,
        totalTravel: minimum.travel,
        examinedSequences: examined,
        artifactDigest: digest,
        globalTimingOptimumEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (
      e instanceof Error &&
      [
        'packed-spin-readout-matching-work-withheld',
        'packed-spin-readout-sequence-work-withheld',
      ].includes(e.message)
    )
      return {
        status: 'packed-spin-readout-search-work-withheld' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
