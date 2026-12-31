import { createHash } from 'node:crypto';
import { verifyColorCodeMovableTimeOptimalProgram } from '../../research/color-code-movable-time-optimal-program-replay.js';
import type { ColorCodeMovableTimeOptimalProgramRequest } from '../../research/color-code-movable-time-optimal-program.js';
import type { compileColorCodeMovableTimePlanningArtifact } from './color-code-movable-time-planning-artifact.js';
export type ColorCodeMovableTimePlanningArtifactReport = ReturnType<
  typeof compileColorCodeMovableTimePlanningArtifact
>;
/** Replay exact weighted scheduling proof and derive phase occupancy
 * directly from each route and resident placement. Bind minimum declared
 * ticks without inferring physical timing. */
export function verifyColorCodeMovableTimePlanningArtifact(
  input: ColorCodeMovableTimeOptimalProgramRequest,
  claimed: ColorCodeMovableTimePlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    v = verifyColorCodeMovableTimeOptimalProgram(r, c.scheduleProof),
    s = c.scheduleProof.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    v.status !== 'verified-time-optimal-movable-color-code-program' ||
    Object.is(s, null) ||
    s.declaredTotalTicks === null
  )
    return mismatch('weighted program proof withheld');
  let placement = r.program.logicalPlacement,
    peak = 0;
  const rows = [];
  for (const layer of s.layers) {
    const occ = [new Set(placement.map((x) => x.vertex)), new Set(placement.map((x) => x.vertex))],
      moved = new Map<string, string>();
    for (const g of layer.gates) {
      for (const x of g.controlPath) occ[g.controlPhase]!.add(x);
      for (const x of g.targetPath) occ[1 - g.controlPhase]!.add(x);
      if (g.moveEndpoint !== 'none')
        moved.set(g.moveEndpoint === 'control' ? g.controlId : g.targetId, g.controlPath.at(-1)!);
    }
    const occupied = occ.map((x) => x.size),
      after = placement.map((x) => ({
        logicalId: x.logicalId,
        vertex: moved.get(x.logicalId) ?? x.vertex,
      })),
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
      movementCommitTicks: moved.size > 0 ? r.movementCommitTicks : 0,
      riskUpperUnits: layer.riskUpperUnits,
      placementBefore: placement,
      placementAfter: after,
    });
    placement = after;
  }
  const digest = createHash('sha256')
    .update(JSON.stringify([r, v.certificate, rows, peak]))
    .digest('hex');
  if (
    JSON.stringify([
      c.artifactDigest,
      c.independentScheduleReplay,
      c.rows,
      c.minimumDeclaredTicks,
      c.declaredRiskUpperUnits,
      c.riskDenominator,
      c.routedLayers,
      c.peakResidentAndPhasePatches,
      c.finalPlacement,
      c.minimumPhysicalTimeEstablished,
      c.hardwareExecuted,
    ]) !==
    JSON.stringify([
      digest,
      v,
      rows,
      s.declaredTotalTicks,
      s.declaredRiskUpperUnits,
      s.riskDenominator,
      s.layers.length,
      peak,
      placement,
      false,
      false,
    ])
  )
    return mismatch('minimum declared-time route resource ledger differs');
  return {
    status: 'verified-movable-color-code-time-planning-artifact' as const,
    certificate: {
      artifactDigest: digest,
      minimumDeclaredTicks: s.declaredTotalTicks,
      declaredRiskUpperUnits: s.declaredRiskUpperUnits,
      riskDenominator: s.riskDenominator,
      peakResidentAndPhasePatches: peak,
      hardwareExecuted: false as const,
    },
  };
}
