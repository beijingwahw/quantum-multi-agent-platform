import { createHash } from 'node:crypto';
import {
  verifyNeutralAtom3dClearance,
  type NeutralAtom3dClearanceRequest,
} from './neutral-atom-3d-clearance.js';
/** Restricted lift / synchronized horizontal transport / lower construction.
 * Exact coloring of planar conflict graph gives minimum number of equally
 * spaced nonnegative auxiliary height levels for this declared family. */
export interface NeutralAtomAuxiliaryPlanesRequest {
  readonly contextId: string;
  readonly coordinateUnit: string;
  readonly tickUnit: string;
  readonly minimumSeparation: number;
  readonly maximumSpeedUnitsPerTick: number;
  readonly maximumHeight: number;
  readonly maxColorWork: number;
  readonly atoms: ReadonlyArray<{
    readonly id: string;
    readonly from: readonly [number, number];
    readonly to: readonly [number, number];
  }>;
}
const valid = (x: number) => Number.isSafeInteger(x) && x >= 0;
const isArray = (x: unknown): boolean => Array.isArray(x);
const exact = (x: bigint) => {
  if (x < 0n || x > BigInt(Number.MAX_SAFE_INTEGER))
    throw new RangeError('Auxiliary plane integer interface overflow');
  return Number(x);
};
const max = (a: bigint, b: bigint) => (a > b ? a : b);
function duration(sq: bigint, speed: bigint) {
  let lo = 1n,
    hi = 1n;
  while ((hi * speed) ** 2n < sq) hi *= 2n;
  while (lo < hi) {
    const mid = (lo + hi) / 2n;
    if ((mid * speed) ** 2n >= sq) hi = mid;
    else lo = mid + 1n;
  }
  return lo;
}
export function planNeutralAtomAuxiliaryPlanes(input: NeutralAtomAuxiliaryPlanesRequest) {
  const r = structuredClone(input);
  if (
    !valid(r.minimumSeparation) ||
    r.minimumSeparation === 0 ||
    !valid(r.maximumSpeedUnitsPerTick) ||
    r.maximumSpeedUnitsPerTick === 0 ||
    !valid(r.maximumHeight) ||
    !valid(r.maxColorWork) ||
    r.maxColorWork === 0 ||
    r.maxColorWork > 20000000 ||
    !isArray(r.atoms) ||
    r.atoms.length < 1 ||
    r.atoms.length > 64
  )
    throw new RangeError('Invalid bounded auxiliary-plane request');
  const n = r.atoms.length,
    d = BigInt(r.minimumSeparation),
    speed = BigInt(r.maximumSpeedUnitsPerTick);
  const to3 = (p: readonly [number, number], z: number): readonly [number, number, number] => {
    const raw: unknown = p;
    if (!Array.isArray(raw) || raw.length !== 2 || !p.every(Number.isSafeInteger))
      throw new RangeError('Invalid planar endpoint shape');
    return [p[0], p[1], z];
  };
  const common = {
    contextId: r.contextId,
    coordinateUnit: r.coordinateUnit,
    tickUnit: r.tickUnit,
    minimumSeparation: r.minimumSeparation,
    maximumSpeedUnitsPerTick: r.maximumSpeedUnitsPerTick,
    maxWork: 2000000,
  };
  // Geometry admission validates complete IDs and all endpoint coordinates.
  for (const end of ['from', 'to'] as const) {
    const reference = verifyNeutralAtom3dClearance({
      ...common,
      ticks: [0, 1],
      atoms: r.atoms.map((a) => ({ id: a.id, positions: [to3(a[end], 0), to3(a[end], 0)] })),
    });
    if (!reference.geometryAdmitted)
      throw new RangeError('Unsafe planar transport endpoint population');
  }
  const neighbors = Array.from({ length: n }, () => new Set<number>()),
    edges: Array<readonly [string, string]> = [];
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const a = r.atoms[i]!,
        b = r.atoms[j]!;
      const report = verifyNeutralAtom3dClearance({
        ...common,
        ticks: [0, 1],
        atoms: [a, b].map((x) => ({ id: x.id, positions: [to3(x.from, 0), to3(x.to, 0)] })),
      });
      if (report.collisionIntervals > 0) {
        neighbors[i]!.add(j);
        neighbors[j]!.add(i);
        edges.push([a.id, b.id]);
      }
    }
  const order = Array.from({ length: n }, (_, i) => i).sort(
    (a, b) => neighbors[b]!.size - neighbors[a]!.size || a - b,
  );
  const maxLevels = Math.min(n, exact(BigInt(r.maximumHeight) / d) + 1);
  let work = 0,
    color = new Array<number>(n).fill(-1),
    found = false,
    levels = 0;
  function search(at: number, used: number, k: number): boolean {
    if (++work > r.maxColorWork) throw new RangeError('Auxiliary plane coloring budget exhausted');
    if (at === n) return true;
    const i = order[at]!;
    for (let c = 0; c < Math.min(k, used + 1); c++) {
      if ([...neighbors[i]!].some((j) => color[j] === c)) continue;
      color[i] = c;
      if (search(at + 1, Math.max(c + 1, used), k)) return true;
      color[i] = -1;
    }
    return false;
  }
  for (let k = 1; k <= maxLevels; k++) {
    color = new Array<number>(n).fill(-1);
    if (search(0, 0, k)) {
      found = true;
      levels = k;
      break;
    }
  }
  let witness: NeutralAtom3dClearanceRequest | null = null,
    proof: ReturnType<typeof verifyNeutralAtom3dClearance> | null = null;
  if (found) {
    const height = BigInt(levels - 1) * d;
    const lift = duration(height * height, speed);
    let maxHorizontal = 0n;
    for (const a of r.atoms) {
      const dx = BigInt(a.to[0]) - BigInt(a.from[0]),
        dy = BigInt(a.to[1]) - BigInt(a.from[1]);
      maxHorizontal = max(maxHorizontal, dx * dx + dy * dy);
    }
    const horizontal = duration(maxHorizontal, speed);
    witness = {
      ...common,
      ticks: [0, exact(lift), exact(lift + horizontal), exact(2n * lift + horizontal)],
      atoms: r.atoms.map((a, i) => {
        const z = exact(BigInt(color[i]!) * d);
        return {
          id: a.id,
          positions: [to3(a.from, 0), to3(a.from, z), to3(a.to, z), to3(a.to, 0)],
        };
      }),
    };
    proof = verifyNeutralAtom3dClearance(witness);
    if (!proof.geometryAdmitted)
      throw new Error('Auxiliary plane coloring failed independent continuous replay');
  }
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    status: found
      ? ('minimum-levels-proved' as const)
      : ('height-cap-infeasible-in-declared-family' as const),
    minimumLevels: found ? levels : null,
    conflictEdges: edges,
    colorWork: work,
    assignment: found
      ? r.atoms.map((a, i) => ({ id: a.id, height: exact(BigInt(color[i]!) * d) }))
      : null,
    witness,
    proof,
    scope: 'equally-spaced-nonnegative-height-three-phase-family' as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
