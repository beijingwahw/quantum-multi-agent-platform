import {
  selectMinimumRecoveryEnvironmentCapacity,
  type MinimumRecoveryEnvironmentCapacityRequest,
} from './minimum-recovery-environment-capacity.js';

type Program = MinimumRecoveryEnvironmentCapacityRequest['programs'][number];
export interface CertifiedResidentRecoveryResourcePlanRequest extends Omit<
  MinimumRecoveryEnvironmentCapacityRequest,
  'programs' | 'maxEnvironmentQubits'
> {
  readonly programs: ReadonlyArray<Program & { readonly residentDataQubits: number }>;
  /** Explicit fixed additional resident register/workspace reservation. */
  readonly otherResidentQubits: number;
  readonly maxTotalDeclaredQubits: number;
}

/** Declared resident data and workspace remain allocated throughout the
 * schedule. The exact recovery-capacity search then gives a minimum total
 * for this explicit additive model, not an inferred hardware layout. */
export function certifyResidentRecoveryResourcePlan(
  input: CertifiedResidentRecoveryResourcePlanRequest,
) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(r.otherResidentQubits, 0, 1000000) ||
    !safe(r.maxTotalDeclaredQubits, 0, 1000000) ||
    !safe(r.programs.length, 1, 4)
  )
    throw new RangeError('Invalid bounded declared resident recovery budget');
  let resident = r.otherResidentQubits;
  const data = r.programs.map((p) => {
    const d = p.circuit.gates[0]?.codeVectors[0]?.length ?? 0;
    if (d < 2 || d > 16 || !safe(p.residentDataQubits, Math.ceil(Math.log2(d)), 1000000))
      throw new RangeError(
        'Declared resident data register cannot contain exact code Hilbert space',
      );
    resident += p.residentDataQubits;
    return {
      id: p.id,
      declaredResidentDataQubits: p.residentDataQubits,
      mathematicalRegisterQubitLower: Math.ceil(Math.log2(d)),
    };
  });
  const scope =
    'minimum-declared-resident-data-plus-constructed-recovery-environment-not-device-layout-or-physical-fault-count' as const;
  if (resident > r.maxTotalDeclaredQubits)
    return { status: 'resident-budget-infeasible' as const, scope, plan: null };
  const result = selectMinimumRecoveryEnvironmentCapacity({
    ...r,
    maxEnvironmentQubits: Math.min(64, r.maxTotalDeclaredQubits - resident),
  });
  if (result.selected === null) return { status: result.status, scope, plan: null, search: result };
  const selected = result.selected,
    s = selected.schedule;
  const env = selected.environmentQubits;
  if (s.peakEnvironmentQubits > env || resident + env > r.maxTotalDeclaredQubits)
    throw new Error('Resident recovery resource budget replay mismatch');
  return {
    status: 'minimum-declared-resident-resource-plan-certified' as const,
    scope,
    search: result,
    plan: {
      declaredDataRegisters: data,
      otherResidentQubits: r.otherResidentQubits,
      residentQubits: resident,
      minimumSharedRecoveryEnvironmentQubits: env,
      minimumTotalDeclaredQubits: resident + env,
      scheduledPeakTotalDeclaredQubits: resident + s.peakEnvironmentQubits,
      declaredQubitCycles: resident * s.makespanCycles + s.environmentQubitCycles,
      makespanCycles: s.makespanCycles,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
