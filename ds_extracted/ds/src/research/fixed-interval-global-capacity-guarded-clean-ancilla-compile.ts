import {
  certifyFixedIntervalGlobalCapacityGuardedSweep,
  type FixedIntervalGlobalCapacityGuardedSweepRequest,
} from './fixed-interval-global-capacity-guarded-sweep.js';
import type { IntervalGuardedAncillaGate } from './fixed-interval-guarded-clean-ancilla-compile.js';
export interface FixedIntervalGlobalCapacityGuardedCleanAncillaCompileRequest extends FixedIntervalGlobalCapacityGuardedSweepRequest {
  readonly maxTruthWork: number;
  readonly maxLogicalGates: number;
  readonly maxCleanAncillas: number;
}
const count = (x: number) => {
  let v = 0;
  while (x) {
    x &= x - 1;
    v++;
  }
  return v;
};
function controlledRotation(vertex: number, control: number): IntervalGuardedAncillaGate[] {
  return [
    { kind: 'h', target: vertex },
    { kind: 'rz', target: vertex, anglePiNumerator: 1, anglePiDenominator: 4 },
    { kind: 'cx', control, target: vertex },
    { kind: 'rz', target: vertex, anglePiNumerator: -1, anglePiDenominator: 4 },
    { kind: 'cx', control, target: vertex },
    { kind: 'h', target: vertex },
  ];
}
/** Exact reversible predicate synthesis from disjoint truth-table minterms.
 * Compute the smaller of f or its complement via XOR of multi-control
 * minterms into a clean predicate, apply controlled Rx(pi/2), then reverse.
 * Each minterm uses reusable clean conjunction scratch; no small rotations. */
export function compileFixedIntervalGlobalCapacityGuardedCleanAncillaSweep(
  input: FixedIntervalGlobalCapacityGuardedCleanAncillaCompileRequest,
) {
  const r = structuredClone(input),
    scope =
      'exact-ideal-global-guard-clean-ancilla-minterm-complement-Clifford-angle-lowering' as const;
  const safe = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi;
  if (
    !safe(r.maxTruthWork, 1, 20_000_000) ||
    !safe(r.maxLogicalGates, 1, 2_000_000) ||
    !safe(r.maxCleanAncillas, 0, 18)
  )
    throw new RangeError('Invalid global guard clean ancilla compilation bounds');
  const reference = certifyFixedIntervalGlobalCapacityGuardedSweep(r);
  if (reference.certificate === null)
    return { status: 'exact-guard-withheld' as const, scope, certificate: null };
  const p = reference.certificate,
    n = p.variables;
  type Plan = {
    vertex: number;
    controls: number[];
    mode: 'identity' | 'unconditional' | 'single' | 'minterms';
    complement: boolean;
    patterns: number[];
    gateCount: number;
    ancillas: number;
  };
  const plans: Plan[] = [];
  let work = 0,
    total = 0,
    peak = 0;
  for (const vertex of p.order) {
    const vb = 1 << vertex,
      slabs = p.globalSlabMasks.filter((m) => (m & vb) !== 0),
      neighbors = p.neighborMasks[vertex]!,
      union = slabs.reduce((s, m) => s | (m & ~vb), neighbors);
    const controls = Array.from({ length: n }, (_, i) => i).filter((i) => (union & (1 << i)) !== 0),
      d = controls.length,
      size = 2 ** d;
    const local = (mask: number) =>
        controls.reduce((s, i, j) => s | ((mask & (1 << i)) !== 0 ? 1 << j : 0), 0),
      neighbor = local(neighbors),
      localSlabs = slabs.map(local);
    const charge = size * (1 + Math.max(1, d) * localSlabs.length);
    if (work + charge > r.maxTruthWork)
      return { status: 'truth-work-budget-exhausted' as const, scope, certificate: null };
    work += charge;
    const yes: number[] = [],
      no: number[] = [];
    for (let mask = 0; mask < size; mask++)
      ((mask & neighbor) === 0 && !localSlabs.some((m) => count(mask & m) >= p.maxConcurrent)
        ? yes
        : no
      ).push(mask);
    let plan: Plan;
    if (yes.length === 0)
      plan = {
        vertex,
        controls,
        mode: 'identity',
        complement: false,
        patterns: [],
        gateCount: 0,
        ancillas: 0,
      };
    else if (no.length === 0)
      plan = {
        vertex,
        controls,
        mode: 'unconditional',
        complement: false,
        patterns: [],
        gateCount: 3,
        ancillas: 0,
      };
    else if (d === 1)
      plan = {
        vertex,
        controls,
        mode: 'single',
        complement: false,
        patterns: yes,
        gateCount: 6 + (yes[0] === 0 ? 2 : 0),
        ancillas: 0,
      };
    else {
      const complement = no.length < yes.length,
        patterns = complement ? no : yes;
      const oneWay = patterns.reduce(
        (s, m) => s + 2 * (d - count(m)) + 2 * d - 3,
        complement ? 1 : 0,
      );
      plan = {
        vertex,
        controls,
        mode: 'minterms',
        complement,
        patterns,
        gateCount: 2 * oneWay + 6,
        ancillas: d - 1,
      };
    }
    if (plan.ancillas > r.maxCleanAncillas)
      return { status: 'clean-ancilla-budget-exhausted' as const, scope, certificate: null };
    if (total + plan.gateCount > r.maxLogicalGates)
      return { status: 'logical-gate-budget-exhausted' as const, scope, certificate: null };
    total += plan.gateCount;
    peak = Math.max(peak, plan.ancillas);
    plans.push(plan);
  }
  const segments = plans.map((plan) => {
    const { vertex, controls, mode, complement, patterns } = plan,
      d = controls.length;
    const prefix: IntervalGuardedAncillaGate[] = [];
    let rotation: IntervalGuardedAncillaGate[] = [],
      predicate: number | null = null;
    if (mode === 'unconditional')
      rotation = [
        { kind: 'h', target: vertex },
        { kind: 'rz', target: vertex, anglePiNumerator: 1, anglePiDenominator: 2 },
        { kind: 'h', target: vertex },
      ];
    else if (mode === 'single') {
      predicate = controls[0]!;
      if (patterns[0] === 0) prefix.push({ kind: 'x', target: predicate });
      rotation = controlledRotation(vertex, predicate);
    } else if (mode === 'minterms') {
      predicate = n;
      if (complement) prefix.push({ kind: 'x', target: n });
      for (const pattern of patterns) {
        const flips = controls
          .filter((_, j) => (pattern & (1 << j)) === 0)
          .map((target) => ({ kind: 'x' as const, target }));
        prefix.push(...flips);
        const compute: IntervalGuardedAncillaGate[] = [];
        if (d === 2)
          prefix.push({ kind: 'ccx', first: controls[0]!, second: controls[1]!, target: n });
        else {
          compute.push({ kind: 'ccx', first: controls[0]!, second: controls[1]!, target: n + 1 });
          for (let j = 2; j < d - 1; j++)
            compute.push({ kind: 'ccx', first: n + j - 1, second: controls[j]!, target: n + j });
          prefix.push(
            ...compute,
            { kind: 'ccx', first: n + d - 2, second: controls[d - 1]!, target: n },
            ...compute.reverse(),
          );
        }
        prefix.push(...flips.reverse());
      }
      rotation = controlledRotation(vertex, predicate);
    }
    const gates = [...prefix, ...rotation, ...[...prefix].reverse()];
    if (gates.length !== plan.gateCount)
      throw new Error('Global guard minterm logical gate count mismatch');
    return {
      vertex,
      controls,
      mode,
      complement,
      patterns,
      predicate,
      rotationOffset: prefix.length,
      rotationLength: rotation.length,
      gates,
    };
  });
  const counts = { h: 0, x: 0, cx: 0, ccx: 0, quarterRz: 0, halfRz: 0, total };
  for (const s of segments)
    for (const g of s.gates) {
      if (g.kind === 'rz') {
        if (g.anglePiDenominator === 4) counts.quarterRz++;
        else counts.halfRz++;
      } else counts[g.kind]++;
    }
  return {
    status: 'compiled-exact' as const,
    scope,
    certificate: {
      modelDigest: p.modelDigest,
      order: p.order,
      dataQubits: n,
      cleanAncillas: peak,
      truthWork: work,
      segments,
      resources: counts,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
