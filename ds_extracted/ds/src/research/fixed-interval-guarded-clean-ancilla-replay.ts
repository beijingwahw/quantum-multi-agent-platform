import { compileFixedIntervalConflictQubo } from './fixed-interval-conflict-qubo.js';
import { verifyFixedIntervalConflictQubo } from './fixed-interval-conflict-qubo-replay.js';
import type {
  compileFixedIntervalGuardedCleanAncillaSweep,
  FixedIntervalGuardedCleanAncillaCompileRequest,
  IntervalGuardedAncillaGate,
} from './fixed-interval-guarded-clean-ancilla-compile.js';
export type FixedIntervalGuardedCleanAncillaReport = ReturnType<
  typeof compileFixedIntervalGuardedCleanAncillaSweep
>;
/** Independent symbolic clean-ancilla proof: compute conjunctions as sets
 * of original zero-literals, validate the exact controlled rotation, and
 * require the inverse compute and input flips. No quantum simulation needed. */
export function verifyFixedIntervalGuardedCleanAncillaSweep(
  input: FixedIntervalGuardedCleanAncillaCompileRequest,
  claimed: FixedIntervalGuardedCleanAncillaReport,
  maxGateReplayWork: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope = 'independent-symbolic-clean-ancilla-conjunction-and-phase-replay' as const;
  if (
    !Number.isSafeInteger(maxGateReplayWork) ||
    maxGateReplayWork < 1 ||
    maxGateReplayWork > 2_000_000
  )
    throw new RangeError('Invalid guarded clean ancilla replay work');
  if (p.status !== 'compiled-exact')
    return { status: 'claimed-compilation-withheld' as const, scope, certificate: null };
  const q = compileFixedIntervalConflictQubo(r);
  if (
    q.certificate === null ||
    verifyFixedIntervalConflictQubo(r, q, r.maxReplayWork).status !== 'verified-exact'
  )
    return { status: 'original-graph-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    n = q.certificate.variables.length;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    scope,
    reason,
    certificate: null,
  });
  if (
    r.order.length !== n ||
    new Set(r.order).size !== n ||
    r.order.some((v) => !Number.isSafeInteger(v) || v < 0 || v >= n)
  )
    throw new RangeError('Invalid original guarded clean ancilla order');
  if (
    c.modelDigest !== q.modelDigest ||
    c.dataQubits !== n ||
    c.order.length !== n ||
    c.order.some((v, i) => v !== r.order[i]) ||
    c.segments.length !== n ||
    !Number.isSafeInteger(c.cleanAncillas) ||
    c.cleanAncillas < 0 ||
    c.cleanAncillas > r.maxCleanAncillas
  )
    return mismatch('original model or clean ancillary population');
  const neighbors = Array.from({ length: n }, () => new Set<number>());
  for (const e of q.certificate.conflicts) {
    neighbors[e.i]!.add(e.j);
    neighbors[e.j]!.add(e.i);
  }
  const counts = { h: 0, x: 0, cx: 0, ccx: 0, quarterRz: 0, halfRz: 0, total: 0 };
  let peak = 0;
  const sameGate = (a: IntervalGuardedAncillaGate | undefined, b: IntervalGuardedAncillaGate) =>
    JSON.stringify(a) === JSON.stringify(b);
  for (const [i, s] of c.segments.entries()) {
    const v = r.order[i]!,
      expected = neighbors[v]!,
      d = expected.size;
    if (
      s.vertex !== v ||
      s.controls.length !== d ||
      new Set(s.controls).size !== d ||
      s.controls.some((x) => !expected.has(x))
    )
      return mismatch('original guard controls');
    if (s.gates.length > maxGateReplayWork - counts.total)
      return { status: 'gate-replay-work-exhausted' as const, scope, certificate: null };
    for (const g of s.gates) {
      counts.total++;
      if (g.kind === 'rz') {
        if (g.anglePiDenominator === 4) counts.quarterRz++;
        else if (Number(g.anglePiDenominator) === 2) counts.halfRz++;
        else return mismatch('unknown exact rotation denominator');
      } else counts[g.kind]++;
    }
    if (d === 0) {
      const exact: IntervalGuardedAncillaGate[] = [
        { kind: 'h', target: v },
        { kind: 'rz', target: v, anglePiNumerator: 1, anglePiDenominator: 2 },
        { kind: 'h', target: v },
      ];
      if (s.gates.length !== 3 || exact.some((g, j) => !sameGate(s.gates[j], g)))
        return mismatch('isolated vertex rotation');
      continue;
    }
    if (s.gates.length !== 2 * d + 2 * (d - 1) + 6) return mismatch('guard segment length');
    const literals = new Map<number, Set<number>>();
    for (const [j, control] of s.controls.entries()) {
      const flip: IntervalGuardedAncillaGate = { kind: 'x', target: control };
      if (!sameGate(s.gates[j], flip) || !sameGate(s.gates[s.gates.length - 1 - j], flip))
        return mismatch('zero-control input flips not restored');
      literals.set(control, new Set([control]));
    }
    const compute = s.gates.slice(d, d + d - 1);
    for (const [j, g] of compute.entries()) {
      if (
        g.kind !== 'ccx' ||
        g.first === g.second ||
        g.target < n ||
        g.target >= n + c.cleanAncillas ||
        literals.has(g.target)
      )
        return mismatch('nonclean or invalid conjunction target');
      const first = literals.get(g.first),
        second = literals.get(g.second);
      if (!first || !second || !sameGate(s.gates[s.gates.length - d - 1 - j], g))
        return mismatch('conjunction inputs or inverse invalid');
      literals.set(g.target, new Set([...first, ...second]));
      peak = Math.max(peak, g.target - n + 1);
    }
    const control = d === 1 ? s.controls[0]! : compute.at(-1)!.target,
      guard = literals.get(control);
    if (guard?.size !== d || [...guard].some((a) => !expected.has(a)))
      return mismatch('computed conjunction is not the full zero-control guard');
    const exact: IntervalGuardedAncillaGate[] = [
      { kind: 'h', target: v },
      { kind: 'rz', target: v, anglePiNumerator: 1, anglePiDenominator: 4 },
      { kind: 'cx', control, target: v },
      { kind: 'rz', target: v, anglePiNumerator: -1, anglePiDenominator: 4 },
      { kind: 'cx', control, target: v },
      { kind: 'h', target: v },
    ];
    if (exact.some((g, j) => !sameGate(s.gates[2 * d - 1 + j], g)))
      return mismatch('controlled rotation phase or target mismatch');
  }
  if (
    peak !== c.cleanAncillas ||
    counts.total > r.maxLogicalGates ||
    Object.entries(counts).some(([key, value]) => c.resources[key as keyof typeof counts] !== value)
  )
    return mismatch('forged clean ancilla or gate resource counts');
  return {
    status: 'verified-exact-logical' as const,
    scope,
    certificate: {
      modelDigest: c.modelDigest,
      dataQubits: n,
      cleanAncillas: peak,
      gateReplayWork: counts.total,
      ancillasRestored: true as const,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
