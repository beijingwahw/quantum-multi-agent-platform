import {
  certifyFixedIntervalGlobalCapacityGuardedSweep,
  type FixedIntervalGlobalCapacityGuardedSweepRequest,
} from './fixed-interval-global-capacity-guarded-sweep.js';
export interface FixedIntervalGlobalCapacityGuardedLogicalCompileRequest extends FixedIntervalGlobalCapacityGuardedSweepRequest {
  readonly maxWalshWork: number;
  readonly maxLogicalGates: number;
}
export type GlobalGuardedLogicalGate =
  | { readonly kind: 'h'; readonly target: number }
  | { readonly kind: 'cx'; readonly control: number; readonly target: number }
  | {
      readonly kind: 'rz';
      readonly target: number;
      readonly anglePiNumerator: string;
      readonly anglePiDenominator: string;
    };
const popcount = (x: number) => {
  let k = 0;
  while (x) {
    x &= x - 1;
    k++;
  }
  return k;
};
/** Any Boolean guard f on other wires gives a projector. Its exact Walsh
 * expansion is a commuting sum of Z strings; the guarded fair X unitary
 * follows by H conjugation, cyclic Gray parity traversal and signed exact
 * Rz(pi*WalshNumerator/2^(controls+1)) rotations. Zero coefficients are omitted. */
export function compileFixedIntervalGlobalCapacityGuardedLogicalSweep(
  input: FixedIntervalGlobalCapacityGuardedLogicalCompileRequest,
) {
  const r = structuredClone(input),
    scope =
      'exact-ideal-higher-order-global-guarded-X-Walsh-gray-logical-circuit-not-hardware' as const;
  const safe = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi;
  if (!safe(r.maxWalshWork, 1, 20_000_000) || !safe(r.maxLogicalGates, 1, 2_000_000))
    throw new RangeError('Invalid higher-order guarded logical compilation bounds');
  const ref = certifyFixedIntervalGlobalCapacityGuardedSweep(r);
  if (ref.certificate === null)
    return { status: 'exact-guard-withheld' as const, scope, certificate: null };
  const p = ref.certificate,
    n = p.variables;
  type Plan = { vertex: number; controls: number[]; walsh: number[]; gates: number };
  const plans: Plan[] = [];
  let work = 0,
    total = 0,
    h = 0,
    cx = 0,
    rz = 0;
  for (const v of p.order) {
    const vbit = 1 << v,
      slabs = p.globalSlabMasks.filter((m) => (m & vbit) !== 0),
      neighbors = p.neighborMasks[v]!,
      union = slabs.reduce((s, m) => s | (m & ~vbit), neighbors);
    const controls = Array.from({ length: n }, (_, i) => i).filter((i) => (union & (1 << i)) !== 0),
      d = controls.length,
      size = 2 ** d;
    const local = (mask: number) =>
      controls.reduce((s, i, j) => s + ((mask & (1 << i)) !== 0 ? 2 ** j : 0), 0);
    const lNeighbor = local(neighbors),
      lSlabs = slabs.map(local),
      charge = size * (d + 1 + Math.max(1, d) * lSlabs.length);
    if (work + charge > r.maxWalshWork)
      return { status: 'walsh-work-budget-exhausted' as const, scope, certificate: null };
    work += charge;
    const walsh: number[] = Array.from({ length: size }, (_, mask) =>
      (mask & lNeighbor) === 0 && !lSlabs.some((s) => popcount(mask & s) >= p.maxConcurrent)
        ? 1
        : 0,
    );
    for (let stride = 1; stride < size; stride *= 2)
      for (let i = 0; i < size; i += 2 * stride)
        for (let j = 0; j < stride; j++) {
          const a = walsh[i + j]!,
            b = walsh[i + j + stride]!;
          walsh[i + j] = a + b;
          walsh[i + j + stride] = a - b;
        }
    const nonzero = walsh.filter((x) => x !== 0).length,
      gates = nonzero === 0 ? 0 : 2 + nonzero + (d ? size : 0);
    if (total + gates > r.maxLogicalGates)
      return { status: 'logical-gate-budget-exhausted' as const, scope, certificate: null };
    if (gates) {
      h += 2;
      cx += d ? size : 0;
      rz += nonzero;
      total += gates;
    }
    plans.push({ vertex: v, controls, walsh, gates });
  }
  const segments = plans.map(({ vertex, controls, walsh, gates: count }) => {
    const gates: GlobalGuardedLogicalGate[] = [];
    const denominator = (1n << BigInt(controls.length + 1)).toString();
    if (count) {
      gates.push({ kind: 'h', target: vertex });
      let previous = 0;
      for (let i = 0; i < walsh.length; i++) {
        const current = i ^ (i >> 1),
          change = previous ^ current;
        if (change !== 0)
          gates.push({ kind: 'cx', control: controls[31 - Math.clz32(change)]!, target: vertex });
        const coefficient = walsh[current]!;
        if (coefficient !== 0)
          gates.push({
            kind: 'rz',
            target: vertex,
            anglePiNumerator: String(coefficient),
            anglePiDenominator: denominator,
          });
        previous = current;
      }
      if (previous !== 0)
        gates.push({ kind: 'cx', control: controls[31 - Math.clz32(previous)]!, target: vertex });
      gates.push({ kind: 'h', target: vertex });
    }
    if (gates.length !== count) throw new Error('Higher-order Walsh logical gate count mismatch');
    return { vertex, controls, walshNumerators: walsh.map(String), gates };
  });
  return {
    status: 'compiled-exact' as const,
    scope,
    certificate: {
      modelDigest: p.modelDigest,
      variables: n,
      order: p.order,
      segments,
      walshWork: work,
      resources: { h, cx, rz, total, ancillas: 0 },
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
