import { createHash } from 'node:crypto';
import {
  solveColorCodeMovableTimeOptimalProgram,
  type ColorCodeMovableTimeOptimalProgramRequest,
} from '../../research/color-code-movable-time-optimal-program.js';
import { verifyColorCodeMovableTimeOptimalProgram } from '../../research/color-code-movable-time-optimal-program-replay.js';
/** Core minimum declared-time movable program artifact with actual
 * placement transitions and per-phase occupied patch resource counts.
 * Optimize only the declared model and retain explicit no-hardware scope. */
export function compileColorCodeMovableTimePlanningArtifact(
  input: ColorCodeMovableTimeOptimalProgramRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-movable-color-code-minimum-declared-time-planning-artifact' as const,
    schedule = solveColorCodeMovableTimeOptimalProgram(r),
    v = verifyColorCodeMovableTimeOptimalProgram(r, schedule);
  if (
    v.status !== 'verified-time-optimal-movable-color-code-program' ||
    !schedule.certificate ||
    schedule.certificate.declaredTotalTicks === null
  )
    return { status: 'movable-time-core-proof-withheld' as const, scope, certificate: null };
  let placement = r.program.logicalPlacement,
    peak = 0;
  const rows = [];
  for (const layer of schedule.certificate.layers) {
    const proof = layer.proof.certificate;
    if (!proof) throw new Error('Time-optimal layer proof absent');
    const resident = placement.map((x) => x.vertex),
      occupied = proof.phaseOccupiedVertices.map((phase) => new Set([...resident, ...phase]).size),
      phase0End = layer.startTick + r.phase0Ticks,
      phase1End = phase0End + r.phase1Ticks;
    peak = Math.max(peak, placement.length, ...occupied);
    rows.push({
      layer: layer.layer,
      startTick: layer.startTick,
      phase0End,
      phase1End,
      commitEnd: layer.endTick,
      phasePatchOccupancy: occupied,
      movementCommitTicks: layer.endTick - phase1End,
      riskUpperUnits: layer.riskUpperUnits,
      placementBefore: placement,
      placementAfter: proof.finalPlacement,
    });
    placement = proof.finalPlacement;
  }
  const digest = createHash('sha256')
    .update(JSON.stringify([r, v.certificate, rows, peak]))
    .digest('hex');
  return {
    status: 'compiled-verified-movable-color-code-time-planning-artifact' as const,
    scope,
    certificate: {
      artifactDigest: digest,
      scheduleProof: schedule,
      independentScheduleReplay: v,
      rows,
      minimumDeclaredTicks: schedule.certificate.declaredTotalTicks,
      declaredRiskUpperUnits: schedule.certificate.declaredRiskUpperUnits,
      riskDenominator: schedule.certificate.riskDenominator,
      routedLayers: schedule.certificate.layers.length,
      peakResidentAndPhasePatches: peak,
      finalPlacement: placement,
      minimumPhysicalTimeEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
