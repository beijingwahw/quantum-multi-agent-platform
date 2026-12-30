import {
  expandExactToffoliCliffordT,
  type IntervalGuardedCliffordTGate,
} from './fixed-interval-guarded-clifford-t-compile.js';
import {
  compileFixedIntervalGlobalCapacityGuardedCleanAncillaSweep,
  type FixedIntervalGlobalCapacityGuardedCleanAncillaCompileRequest,
} from './fixed-interval-global-capacity-guarded-clean-ancilla-compile.js';
import { verifyFixedIntervalGlobalCapacityGuardedCleanAncillaSweep } from './fixed-interval-global-capacity-guarded-clean-ancilla-replay.js';
export interface FixedIntervalGlobalCapacityGuardedCliffordTCompileRequest extends FixedIntervalGlobalCapacityGuardedCleanAncillaCompileRequest {
  readonly maxPredicateReplayWork: number;
  readonly maxCliffordTGates: number;
}
/** Reuse the exact standard Toffoli decomposition, not a relative-phase
 * substitution, and map only Clifford-angle Rz gates into T/S phases with
 * tracked global phase. This avoids arbitrary small-angle synthesis. */
export function compileFixedIntervalGlobalCapacityGuardedCliffordT(
  input: FixedIntervalGlobalCapacityGuardedCliffordTCompileRequest,
) {
  const r = structuredClone(input),
    scope = 'exact-global-capacity-clean-predicate-Clifford-T-lowering-not-native' as const;
  if (
    !Number.isSafeInteger(r.maxCliffordTGates) ||
    r.maxCliffordTGates < 1 ||
    r.maxCliffordTGates > 2_000_000
  )
    throw new RangeError('Invalid global guarded Clifford T gate cap');
  const p = compileFixedIntervalGlobalCapacityGuardedCleanAncillaSweep(r);
  if (p.certificate === null)
    return { status: 'clean-predicate-compilation-withheld' as const, scope, certificate: null };
  if (
    verifyFixedIntervalGlobalCapacityGuardedCleanAncillaSweep(r, p, r.maxPredicateReplayWork)
      .status !== 'verified-exact-logical'
  )
    return { status: 'clean-predicate-replay-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    z = c.resources,
    total = z.total + 14 * z.ccx;
  if (total > r.maxCliffordTGates)
    return {
      status: 'clifford-t-gate-budget-exhausted' as const,
      scope,
      certificate: null,
      requiredCliffordTGates: total,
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
    gates.length !== total ||
    counts.t + counts.tdg !== 7 * z.ccx + z.quarterRz ||
    counts.cx !== z.cx + 6 * z.ccx ||
    counts.h !== z.h + 2 * z.ccx
  )
    throw new Error('Global guarded Clifford T resource expansion mismatch');
  return {
    status: 'compiled-exact' as const,
    scope,
    certificate: {
      modelDigest: c.modelDigest,
      order: c.order,
      dataQubits: c.dataQubits,
      cleanAncillas: c.cleanAncillas,
      gates,
      globalPhasePiOver8Units: phase,
      resources: { ...counts, tCount: counts.t + counts.tdg, total },
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
