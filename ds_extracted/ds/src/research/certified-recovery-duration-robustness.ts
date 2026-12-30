import {
  certifyResidentRecoveryResourcePlan,
  type CertifiedResidentRecoveryResourcePlanRequest,
} from './certified-resident-recovery-resource-plan.js';

type Program = CertifiedResidentRecoveryResourcePlanRequest['programs'][number];
export interface CertifiedRecoveryDurationRobustnessRequest extends Omit<
  CertifiedResidentRecoveryResourcePlanRequest,
  'programs' | 'maxTotalWork'
> {
  readonly programs: ReadonlyArray<
    Omit<Program, 'stageDurationCycles'> & {
      readonly stageDurations: ReadonlyArray<{
        readonly nominalCycles: number;
        readonly upperCycles: number;
      }>;
    }
  >;
  readonly maxWorkPerPlan: number;
  readonly maxCombinedWork: number;
}

/** Rectangular duration uncertainty for independent nonpreemptive stages.
 * Reserve the upper duration intervals; running an actual shorter stage at
 * its reserved planned start cannot violate precedence/capacity. Since the
 * all-upper realization is itself allowed, a completed exact minimum
 * upper-duration plan is robust-optimal within this declared model. */
export function certifyRecoveryDurationRobustness(
  input: CertifiedRecoveryDurationRobustnessRequest,
) {
  const r = structuredClone(input);
  const safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(r.programs.length, 1, 4) ||
    !safe(r.maxWorkPerPlan, 1, 200000000) ||
    !safe(r.maxCombinedWork, 1, 200000000) ||
    r.programs.some(
      (p) =>
        p.stageDurations.length !== p.circuit.gates.length ||
        p.stageDurations.some(
          (d) => !safe(d.nominalCycles, 1, 64) || !safe(d.upperCycles, d.nominalCycles, 64),
        ),
    )
  )
    throw new RangeError('Invalid declared recovery stage duration uncertainty');
  const scope =
    'robust-optimal-declared-upper-duration-reservation-not-measured-hardware-timing' as const;
  if (2 * r.maxWorkPerPlan > r.maxCombinedWork)
    return {
      status: 'combined-plan-budget-exhausted' as const,
      scope,
      nominal: null,
      robust: null,
    };
  const run = (which: 'nominalCycles' | 'upperCycles') =>
    certifyResidentRecoveryResourcePlan({
      ...r,
      maxTotalWork: r.maxWorkPerPlan,
      programs: r.programs.map(({ stageDurations, ...p }) => ({
        ...p,
        stageDurationCycles: stageDurations.map((d) => d[which]),
      })),
    });
  const nominal = run('nominalCycles'),
    robust = run('upperCycles');
  if (robust.plan === null) return { status: robust.status, scope, nominal, robust };
  if (nominal.plan === null)
    return { status: 'nominal-comparison-not-certified' as const, scope, nominal, robust };
  if (robust.plan.minimumTotalDeclaredQubits < nominal.plan.minimumTotalDeclaredQubits)
    throw new Error('Robust upper duration capacity contradicts nominal monotonicity');
  return {
    status: 'minimum-declared-robust-recovery-plan-certified' as const,
    scope,
    nominal,
    robust,
    additionalDeclaredQubits:
      robust.plan.minimumTotalDeclaredQubits - nominal.plan.minimumTotalDeclaredQubits,
    fixedUpperDurationReservation: true as const,
    quantumAdvantageClaimAllowed: false as const,
  };
}
