import { createHash } from 'node:crypto';
import { verifyNeutralAtom3dClearance } from './neutral-atom-3d-clearance.js';
type Position = readonly [number, number];
export interface NeutralAtomAodStrokeRequest {
  readonly contextId: string;
  readonly coordinateUnit: string;
  readonly tickUnit: string;
  readonly minimumSeparation: number;
  readonly maximumSpeedUnitsPerTick: number;
  /** Opt-in occupied Cartesian pickup intersection closure. */
  readonly requirePickupIntersectionClosure?: boolean | undefined;
  readonly startTick: number;
  readonly endTick: number;
  readonly atoms: ReadonlyArray<{
    readonly id: string;
    readonly from: Position;
    readonly to: Position;
    readonly carriedByAod: boolean;
  }>;
}
const id = (s: string) => typeof s === 'string' && s.trim().length > 0;
const sign = (a: number, b: number) => (a < b ? -1 : a > b ? 1 : 0);
function xy(p: Position): readonly [number, number, number] {
  const raw: unknown = p;
  if (!Array.isArray(raw) || raw.length !== 2 || !p.every(Number.isSafeInteger))
    throw new RangeError('Invalid AOD planar coordinate');
  return [p[0], p[1], 0];
}
/** One declared simultaneous AOD stroke. Shared rows/columns must remain
 * shared and both line orders must be preserved; stationary traps remain
 * included in independent continuous collision and speed replay. */
export function verifyNeutralAtomAodStroke(input: NeutralAtomAodStrokeRequest) {
  const r = structuredClone(input);
  const raw: unknown = r.atoms;
  if (
    !Array.isArray(raw) ||
    raw.length < 1 ||
    raw.length > 4096 ||
    !id(r.contextId) ||
    !id(r.coordinateUnit) ||
    !id(r.tickUnit) ||
    (r.requirePickupIntersectionClosure !== undefined &&
      typeof r.requirePickupIntersectionClosure !== 'boolean')
  )
    throw new RangeError('Invalid AOD stroke population');
  for (const a of r.atoms) {
    const carried: unknown = a.carriedByAod;
    if (typeof carried !== 'boolean') throw new RangeError('Invalid AOD carried flag');
    if (!a.carriedByAod && (a.from[0] !== a.to[0] || a.from[1] !== a.to[1]))
      throw new RangeError('Stationary trap atom cannot teleport');
  }
  const proof = verifyNeutralAtom3dClearance({
    contextId: r.contextId,
    coordinateUnit: r.coordinateUnit,
    tickUnit: r.tickUnit,
    minimumSeparation: r.minimumSeparation,
    maximumSpeedUnitsPerTick: r.maximumSpeedUnitsPerTick,
    maxWork: 20000000,
    ticks: [r.startTick, r.endTick],
    atoms: r.atoms.map((a) => ({ id: a.id, positions: [xy(a.from), xy(a.to)] })),
  });
  let rowViolations = 0,
    columnViolations = 0;
  const carried = r.atoms.filter((a) => a.carriedByAod);
  for (let i = 0; i < carried.length; i++)
    for (let j = i + 1; j < carried.length; j++) {
      const a = carried[i]!,
        b = carried[j]!;
      if (sign(a.from[0], b.from[0]) !== sign(a.to[0], b.to[0])) columnViolations++;
      if (sign(a.from[1], b.from[1]) !== sign(a.to[1], b.to[1])) rowViolations++;
    }
  const activeX = new Set(carried.map((a) => a.from[0]));
  const activeY = new Set(carried.map((a) => a.from[1]));
  const pickupIntersectionViolations = r.atoms.filter(
    (a) => !a.carriedByAod && activeX.has(a.from[0]) && activeY.has(a.from[1]),
  ).length;
  const pickupIntersectionClosureEnforced = r.requirePickupIntersectionClosure === true;
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    carriedAtoms: carried.length,
    rowViolations,
    columnViolations,
    pickupIntersectionViolations,
    pickupIntersectionClosureEnforced,
    geometry: proof,
    admitted:
      proof.geometryAdmitted &&
      rowViolations === 0 &&
      columnViolations === 0 &&
      (!pickupIntersectionClosureEnforced || pickupIntersectionViolations === 0),
    scope: 'single-declared-planar-aod-stroke-order-and-clearance' as const,
    hardwareFidelityProved: false as const,
  };
}
