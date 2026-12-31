import {
  solveColorCodeMovableTimeOptimalProgram,
  type ColorCodeMovableTimeOptimalProgramRequest,
} from './color-code-movable-time-optimal-program.js';
import {
  verifyColorCodeMovableTimeOptimalProgram,
  type ColorCodeMovableTimeOptimalProgramReport,
} from './color-code-movable-time-optimal-program-replay.js';
export interface ColorCodeMovableTimeResourceFrontierRequest {
  readonly base: Omit<ColorCodeMovableTimeOptimalProgramRequest, 'maxResidentAndPhasePatches'>;
  readonly candidatePatchCaps: readonly number[];
  readonly maxMenuOptions: number;
}
/** Exact finite patch-cap/time frontier under identical declared timing
 * and routing model. Each cap is independently solved and replayed; an
 * unknown row withholds complete frontier claims. Smaller equal-time
 * caps dominate larger ones; only strict time decreases are retained. */
export function certifyColorCodeMovableTimeResourceFrontier(
  input: ColorCodeMovableTimeResourceFrontierRequest,
) {
  const r = structuredClone(input),
    scope = 'complete-finite-movable-color-code-patch-time-frontier' as const,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.candidatePatchCaps.length, 1, 16) ||
    !safe(r.maxMenuOptions, 1, 16) ||
    new Set(r.candidatePatchCaps).size !== r.candidatePatchCaps.length ||
    r.candidatePatchCaps.some((x) => !safe(x, 1, 256))
  )
    throw new RangeError('Invalid bounded color-code resource frontier');
  if (r.candidatePatchCaps.length > r.maxMenuOptions)
    return {
      status: 'movable-resource-frontier-menu-budget-withheld' as const,
      scope,
      certificate: null,
    };
  const caps = [...r.candidatePatchCaps].sort((a, b) => a - b),
    rows: Array<{
      patchCap: number;
      minimumDeclaredTicks: number | null;
      proof: ColorCodeMovableTimeOptimalProgramReport;
    }> = [],
    frontier: Array<{ patchCap: number; minimumDeclaredTicks: number }> = [];
  let best: number | null = null;
  for (const patchCap of caps) {
    const req = { ...r.base, maxResidentAndPhasePatches: patchCap },
      proof = solveColorCodeMovableTimeOptimalProgram(req),
      v = verifyColorCodeMovableTimeOptimalProgram(req, proof);
    if (!v.certificate)
      return {
        status: 'movable-resource-frontier-row-withheld' as const,
        scope,
        certificate: null,
      };
    const time = v.certificate.minimumDeclaredTicks;
    if (best !== null && (time === null || time > best))
      throw new Error('Increasing patch capacity cannot worsen optimum');
    if (time !== null && (best === null || time < best)) {
      best = time;
      frontier.push({ patchCap, minimumDeclaredTicks: time });
    }
    rows.push({ patchCap, minimumDeclaredTicks: time, proof });
  }
  return {
    status: 'certified-complete-movable-color-code-resource-time-frontier' as const,
    scope,
    certificate: {
      rows,
      frontier,
      completeWithinDeclaredCapMenu: true as const,
      minimumPhysicalTimeEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
