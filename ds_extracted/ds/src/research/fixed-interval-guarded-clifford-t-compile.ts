import {
  compileFixedIntervalGuardedCleanAncillaSweep,
  type FixedIntervalGuardedCleanAncillaCompileRequest,
} from './fixed-interval-guarded-clean-ancilla-compile.js';
import { verifyFixedIntervalGuardedCleanAncillaSweep } from './fixed-interval-guarded-clean-ancilla-replay.js';
export interface FixedIntervalGuardedCliffordTCompileRequest extends FixedIntervalGuardedCleanAncillaCompileRequest {
  readonly maxGateReplayWork: number;
  readonly maxCliffordTGates: number;
}
export type IntervalGuardedCliffordTGate =
  | { readonly kind: 'h' | 'x' | 's' | 'sdg' | 't' | 'tdg'; readonly target: number }
  | { readonly kind: 'cx'; readonly control: number; readonly target: number };
/** Exact 7-T/6-CX/2-H Toffoli over standard phase gates; see
 * arXiv:1210.0974 and 1206.0758. No relative-phase Toffoli substitution. */
export function expandExactToffoliCliffordT(
  a: number,
  b: number,
  c: number,
): IntervalGuardedCliffordTGate[] {
  return [
    { kind: 'h', target: c },
    { kind: 'cx', control: b, target: c },
    { kind: 'tdg', target: c },
    { kind: 'cx', control: a, target: c },
    { kind: 't', target: c },
    { kind: 'cx', control: b, target: c },
    { kind: 'tdg', target: c },
    { kind: 'cx', control: a, target: c },
    { kind: 't', target: b },
    { kind: 't', target: c },
    { kind: 'h', target: c },
    { kind: 'cx', control: a, target: b },
    { kind: 't', target: a },
    { kind: 'tdg', target: b },
    { kind: 'cx', control: a, target: b },
  ];
}
/** Expand a verified clean-ancilla guard to exact Clifford+T. Replacing Rz
 * with phase gates adds only a tracked global phase in units of pi/8. */
export function compileFixedIntervalGuardedCliffordT(
  input: FixedIntervalGuardedCliffordTCompileRequest,
) {
  const r = structuredClone(input),
    scope =
      'exact-logical-clifford-T-clean-ancilla-sweep-with-explicit-global-phase-not-factory-cost' as const;
  const common = { scope, quantumAdvantageClaimAllowed: false as const };
  if (
    !Number.isSafeInteger(r.maxCliffordTGates) ||
    r.maxCliffordTGates < 1 ||
    r.maxCliffordTGates > 2_000_000
  )
    throw new RangeError('Invalid Clifford T gate budget');
  const p = compileFixedIntervalGuardedCleanAncillaSweep(r);
  if (p.certificate === null)
    return { ...common, status: 'clean-ancilla-compilation-withheld' as const, certificate: null };
  if (
    verifyFixedIntervalGuardedCleanAncillaSweep(r, p, r.maxGateReplayWork).status !==
    'verified-exact-logical'
  )
    return { ...common, status: 'clean-ancilla-replay-withheld' as const, certificate: null };
  const c = p.certificate,
    z = c.resources,
    required = z.total + 14 * z.ccx;
  if (required > r.maxCliffordTGates)
    return {
      ...common,
      status: 'clifford-t-gate-budget-exhausted' as const,
      certificate: null,
      requiredCliffordTGates: required,
    };
  const gates: IntervalGuardedCliffordTGate[] = [];
  let phase = 0;
  for (const segment of c.segments)
    for (const g of segment.gates) {
      if (g.kind === 'ccx') gates.push(...expandExactToffoliCliffordT(g.first, g.second, g.target));
      else if (g.kind === 'rz') {
        if (g.anglePiDenominator === 4) {
          gates.push({ kind: g.anglePiNumerator === 1 ? 't' : 'tdg', target: g.target });
          phase -= g.anglePiNumerator;
        } else {
          gates.push({ kind: g.anglePiNumerator === 1 ? 's' : 'sdg', target: g.target });
          phase -= 2 * g.anglePiNumerator;
        }
      } else gates.push(g);
    }
  const counts = { h: 0, x: 0, cx: 0, s: 0, sdg: 0, t: 0, tdg: 0 };
  for (const g of gates) counts[g.kind]++;
  if (
    gates.length !== required ||
    counts.t + counts.tdg !== 7 * z.ccx + z.quarterRz ||
    counts.cx !== z.cx + 6 * z.ccx ||
    counts.h !== z.h + 2 * z.ccx
  )
    throw new Error('Exact Clifford T decomposition count mismatch');
  return {
    ...common,
    status: 'compiled-exact' as const,
    certificate: {
      modelDigest: c.modelDigest,
      order: c.order,
      dataQubits: c.dataQubits,
      cleanAncillas: c.cleanAncillas,
      gates,
      globalPhasePiOver8Units: phase,
      resources: { ...counts, tCount: counts.t + counts.tdg, total: gates.length },
    },
  };
}
