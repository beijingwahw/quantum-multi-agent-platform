import { createHash } from 'node:crypto';
import {
  solveColorCodeMovableProgramSchedule,
  type ColorCodeMovableProgramScheduleRequest,
} from '../../research/color-code-movable-program-schedule.js';
import { verifyColorCodeMovableProgramSchedule } from '../../research/color-code-movable-program-schedule-replay.js';
export interface ColorCodeMovableProgramPlanningArtifactRequest {
  readonly schedule: ColorCodeMovableProgramScheduleRequest;
  readonly phase0Ticks: number;
  readonly phase1Ticks: number;
  /** Declared nonoverlapped classical commit latency if any endpoint moves. */
  readonly movementCommitTicks: number;
  readonly maxTotalTicks: number;
}
/** Compile a verified minimum-depth logical route into an explicit
 * deterministic phase/placement resource artifact. Time uses declared
 * durations and includes move commit latency; it is not a physical
 * timing or minimum-total-time claim. */
export function compileColorCodeMovableProgramPlanningArtifact(
  input: ColorCodeMovableProgramPlanningArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'color-code-movable-program-declared-phase-time-resource-artifact' as const,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.phase0Ticks, 1, 1_000_000) ||
    !safe(r.phase1Ticks, 1, 1_000_000) ||
    !safe(r.movementCommitTicks, 0, 1_000_000) ||
    !safe(r.maxTotalTicks, 1, 1_000_000_000)
  )
    throw new RangeError('Invalid bounded movable program timing');
  const schedule = solveColorCodeMovableProgramSchedule(r.schedule),
    v = verifyColorCodeMovableProgramSchedule(r.schedule, schedule);
  if (
    !schedule.certificate ||
    v.status !== 'verified-optimal-movable-color-code-program' ||
    Object.is(v.certificate, null) ||
    schedule.certificate.depth === null
  )
    return {
      status: 'color-code-program-core-minimum-depth-withheld' as const,
      scope,
      certificate: null,
    };
  let time = 0,
    placement = r.schedule.logicalPlacement,
    peak = 0;
  const rows = [];
  for (const layer of schedule.certificate.layers) {
    const proof = layer.proof.certificate;
    if (!proof) throw new Error('Verified layer evidence absent');
    const phase0Start = time,
      phase0End = time + r.phase0Ticks,
      phase1End = phase0End + r.phase1Ticks,
      moved = layer.gates.filter((g) => g.moveEndpoint !== 'none').length,
      commitEnd = phase1End + (moved > 0 ? r.movementCommitTicks : 0),
      resident = placement.map((x) => x.vertex),
      occupied = proof.phaseOccupiedVertices.map((xs) => new Set([...resident, ...xs]).size);
    peak = Math.max(peak, placement.length, ...occupied);
    rows.push({
      layer: layer.layer,
      phase0Start,
      phase0End,
      phase1End,
      commitEnd,
      movedLogicalEndpoints: moved,
      phasePatchOccupancy: occupied,
      placementBefore: placement,
      placementAfter: proof.finalPlacement,
    });
    time = commitEnd;
    placement = proof.finalPlacement;
  }
  if (time > r.maxTotalTicks)
    return {
      status: 'color-code-program-core-witness-time-cap-exceeded' as const,
      scope,
      certificate: null,
    };
  const digest = createHash('sha256')
    .update(JSON.stringify([r, v.certificate, rows, time, peak]))
    .digest('hex');
  return {
    status: 'compiled-verified-color-code-movable-program-planning-artifact' as const,
    scope,
    certificate: {
      artifactDigest: digest,
      scheduleProof: schedule,
      independentScheduleReplay: v,
      rows,
      minimumRoutedLayers: schedule.certificate.depth,
      declaredTotalTicks: time,
      peakResidentAndPhasePatches: peak,
      finalPlacement: placement,
      minimumTotalTimeEstablished: false as const,
      physicalLogicalChannelEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
