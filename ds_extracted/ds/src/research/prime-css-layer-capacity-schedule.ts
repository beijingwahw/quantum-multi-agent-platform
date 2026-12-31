import {
  compilePrimeCssPhysicalLayers,
  type PrimeCssPhysicalGate,
} from './prime-css-physical-layer-ledger.js';
import type { PrimeCssEncodedCliffordProgramRequest } from './prime-css-encoded-clifford-program.js';
export interface PrimeCssLayerCapacityScheduleRequest {
  readonly program: PrimeCssEncodedCliffordProgramRequest;
  readonly maximumParallelGates: number;
  readonly maximumActiveQudits: number;
  readonly maxOutputLayers: number;
  readonly maxPackingWork: number;
}
/** Original layers are barriers. Within a disjoint layer, for L sublayers,
 * distribute two-qudit gates as evenly as possible. The sum of remaining
 * one-gate capacities min(G-d,Q-2d) is maximal by discrete concavity, so
 * failed capacities are definitive and first feasible L is minimal. */
export function certifyPrimeCssLayerCapacitySchedule(input: PrimeCssLayerCapacityScheduleRequest) {
  const r = structuredClone(input),
    safe = (v: number, hi: number) => Number.isSafeInteger(v) && v >= 1 && v <= hi;
  if (
    !safe(r.maximumParallelGates, 100000) ||
    !safe(r.maximumActiveQudits, 100000) ||
    !safe(r.maxOutputLayers, 100000) ||
    !safe(r.maxPackingWork, 2000000)
  )
    throw new RangeError('Invalid bounded prime CSS layer capacity schedule');
  const expanded = compilePrimeCssPhysicalLayers(r.program),
    scope =
      'minimum-declared-capacity-sublayers-preserving-every-verified-original-layer-barrier' as const;
  if (expanded.certificate === null)
    return { status: 'physical-expansion-withheld' as const, scope, certificate: null };
  const G = r.maximumParallelGates,
    Q = r.maximumActiveQudits,
    maxTwo = Math.min(G, Math.floor(Q / 2));
  let work = 0,
    total = 0,
    peakActiveQudits = 0;
  const originals = [];
  for (const row of expanded.certificate.layers) {
    const one = row.gates.filter((g) => g.operands.length === 1),
      two = row.gates.filter((g) => g.operands.length === 2);
    if (one.length + two.length !== row.gates.length)
      throw new Error('Unexpected physical gate arity');
    if (two.length > 0 && maxTwo === 0)
      return { status: 'two-qudit-capacity-infeasible' as const, scope, certificate: null };
    const lower = Math.max(
      1,
      Math.ceil((one.length + two.length) / G),
      Math.ceil((one.length + 2 * two.length) / Q),
      two.length === 0 ? 0 : Math.ceil(two.length / maxTwo),
    );
    let chosen: number[] | null = null,
      lowerExcluded = lower - 1;
    for (let L = lower; L <= Math.max(1, row.gates.length); L++) {
      if (total + L > r.maxOutputLayers)
        return { status: 'output-layer-budget-exhausted' as const, scope, certificate: null };
      if (work + L > r.maxPackingWork)
        return { status: 'packing-work-exhausted' as const, scope, certificate: null };
      work += L;
      const d = Array.from(
        { length: L },
        (_, i) => Math.floor(two.length / L) + Number(i < two.length % L),
      );
      const singles = d.reduce((s, v) => s + Math.min(G - v, Q - 2 * v), 0);
      if (d.every((v) => v <= maxTwo) && singles >= one.length) {
        chosen = d;
        break;
      }
      lowerExcluded = L;
    }
    if (chosen === null)
      throw new Error('Individually feasible disjoint gate layer has no packing');
    const bins: Array<{ gates: PrimeCssPhysicalGate[]; activeQudits: number }> = [],
      initial = one.length;
    let ai = 0,
      bi = 0;
    for (const d of chosen) {
      const s = Math.min(G - d, Q - 2 * d, one.length - ai),
        gates = [...two.slice(bi, bi + d), ...one.slice(ai, ai + s)];
      bi += d;
      ai += s;
      const active = gates.reduce((a, g) => a + g.operands.length, 0);
      if (gates.length > G || active > Q)
        throw new Error('Capacity packing witness exceeds declared limit');
      bins.push({ gates, activeQudits: active });
      peakActiveQudits = Math.max(peakActiveQudits, active);
    }
    if (ai !== initial || bi !== two.length) throw new Error('Packed layer omitted gate');
    total += bins.length;
    originals.push({
      cycle: row.cycle,
      layer: row.layer,
      oneQuditGates: one.length,
      twoQuditGates: two.length,
      minimumSublayers: bins.length,
      allSmallerExcludedThrough: lowerExcluded,
      bins,
    });
  }
  return {
    status: 'certified-minimum' as const,
    scope,
    certificate: {
      programDigest: expanded.certificate.programDigest,
      layerDigest: expanded.certificate.layerDigest,
      originalLayers: expanded.certificate.declaredPhysicalLayers,
      scheduledSublayers: total,
      physicalGateCount: expanded.certificate.physicalGateCount,
      peakActiveQudits,
      work,
      originals,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
