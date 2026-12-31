import { createHash } from 'node:crypto';
import { verifyColorCodeMovableProgramSchedule } from '../../research/color-code-movable-program-schedule-replay.js';
import type {
  ColorCodeMovableProgramPlanningArtifactRequest,
  compileColorCodeMovableProgramPlanningArtifact,
} from './color-code-movable-program-planning-artifact.js';
export type ColorCodeMovableProgramPlanningArtifactReport = ReturnType<
  typeof compileColorCodeMovableProgramPlanningArtifact
>;
/** Independently replay the minimum-depth route, reconstruct per-phase
 * resident+route patch union and commit-time progression, and enforce the
 * declared witness deadline without claiming minimum physical time. */
export function verifyColorCodeMovableProgramPlanningArtifact(
  input: ColorCodeMovableProgramPlanningArtifactRequest,
  claimed: ColorCodeMovableProgramPlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.phase0Ticks, 1, 1_000_000) ||
    !safe(r.phase1Ticks, 1, 1_000_000) ||
    !safe(r.movementCommitTicks, 0, 1_000_000) ||
    !safe(r.maxTotalTicks, 1, 1_000_000_000)
  )
    throw new RangeError('Invalid bounded movable program timing replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    v = verifyColorCodeMovableProgramSchedule(r.schedule, c.scheduleProof),
    schedule = c.scheduleProof.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    v.status !== 'verified-optimal-movable-color-code-program' ||
    Object.is(v.certificate, null) ||
    Object.is(schedule, null) ||
    schedule.depth === null
  )
    return mismatch('minimum routed layer proof withheld');
  let time = 0,
    peak = 0,
    placement = r.schedule.logicalPlacement;
  const rows = [];
  for (const layer of schedule.layers) {
    const phase0 = new Set(placement.map((x) => x.vertex)),
      phase1 = new Set(placement.map((x) => x.vertex)),
      updates = new Map<string, string>();
    for (const g of layer.gates) {
      const paths =
        g.controlPhase === 0 ? [g.controlPath, g.targetPath] : [g.targetPath, g.controlPath];
      for (const x of paths[0]!) phase0.add(x);
      for (const x of paths[1]!) phase1.add(x);
      if (g.moveEndpoint !== 'none')
        updates.set(g.moveEndpoint === 'control' ? g.controlId : g.targetId, g.controlPath.at(-1)!);
    }
    const phase0Start = time,
      phase0End = time + r.phase0Ticks,
      phase1End = phase0End + r.phase1Ticks,
      commitEnd = phase1End + (updates.size > 0 ? r.movementCommitTicks : 0),
      after = placement.map((x) => ({
        logicalId: x.logicalId,
        vertex: updates.get(x.logicalId) ?? x.vertex,
      })),
      occupied = [phase0.size, phase1.size];
    peak = Math.max(peak, placement.length, ...occupied);
    rows.push({
      layer: layer.layer,
      phase0Start,
      phase0End,
      phase1End,
      commitEnd,
      movedLogicalEndpoints: updates.size,
      phasePatchOccupancy: occupied,
      placementBefore: placement,
      placementAfter: after,
    });
    time = commitEnd;
    placement = after;
  }
  const digest = createHash('sha256')
    .update(JSON.stringify([r, v.certificate, rows, time, peak]))
    .digest('hex');
  if (
    time > r.maxTotalTicks ||
    JSON.stringify([
      c.artifactDigest,
      c.independentScheduleReplay,
      c.rows,
      c.minimumRoutedLayers,
      c.declaredTotalTicks,
      c.peakResidentAndPhasePatches,
      c.finalPlacement,
      c.minimumTotalTimeEstablished,
      c.physicalLogicalChannelEstablished,
      c.hardwareExecuted,
    ]) !==
      JSON.stringify([digest, v, rows, schedule.depth, time, peak, placement, false, false, false])
  )
    return mismatch('declared time, patch occupancy, final placement or scope differs');
  return {
    status: 'verified-color-code-movable-program-planning-artifact' as const,
    certificate: {
      artifactDigest: digest,
      minimumRoutedLayers: schedule.depth,
      declaredTotalTicks: time,
      peakResidentAndPhasePatches: peak,
      hardwareExecuted: false as const,
    },
  };
}
