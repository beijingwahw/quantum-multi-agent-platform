import {
  scheduleCertifiedRecoveryEnvironments,
  type CertifiedRecoveryEnvironmentScheduleRequest,
} from './certified-recovery-environment-schedule.js';

export interface CertifiedRecoveryEnvironmentFrontierRequest extends Omit<
  CertifiedRecoveryEnvironmentScheduleRequest,
  'sharedEnvironmentQubits' | 'maxTotalWork'
> {
  readonly maxEnvironmentQubits: number;
  readonly maxCapacityChecks: number;
  readonly maxWorkPerCapacity: number;
  readonly maxTotalWork: number;
}

/** Complete declared integer-capacity time-space Pareto frontier.
 * Solve minimum makespan for every capacity, discard dominated actual peaks.
 * An unresolved capacity proof prevents a completeness claim. */
export function certifyRecoveryEnvironmentFrontier(
  input: CertifiedRecoveryEnvironmentFrontierRequest,
) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(r.maxEnvironmentQubits, 0, 64) ||
    !safe(r.maxCapacityChecks, 1, 65) ||
    !safe(r.maxWorkPerCapacity, 1, 200000000) ||
    !safe(r.maxTotalWork, 1, 200000000)
  )
    throw new RangeError('Invalid bounded recovery environment frontier');
  const scope =
    'complete-declared-integer-clock-environment-time-space-frontier-not-physical-device-frontier' as const;
  const capacityCount = r.maxEnvironmentQubits + 1,
    work = capacityCount * r.maxWorkPerCapacity;
  if (capacityCount > r.maxCapacityChecks || work > r.maxTotalWork)
    return { status: 'capacity-frontier-budget-exhausted' as const, scope, frontier: null };
  type Schedule = NonNullable<ReturnType<typeof scheduleCertifiedRecoveryEnvironments>['schedule']>;
  const candidates: Array<{
    capacity: number;
    peakEnvironmentQubits: number;
    makespanCycles: number;
    schedule: Schedule;
  }> = [];
  const checks: Array<{ capacity: number; status: string; makespanCycles: number | null }> = [];
  for (let capacity = 0; capacity <= r.maxEnvironmentQubits; capacity++) {
    const e = scheduleCertifiedRecoveryEnvironments({
      ...r,
      sharedEnvironmentQubits: capacity,
      maxTotalWork: r.maxWorkPerCapacity,
    });
    checks.push({ capacity, status: e.status, makespanCycles: e.schedule?.makespanCycles ?? null });
    if (e.schedule === null) {
      if (
        e.status !== 'environment-capacity-infeasible' &&
        e.status !== 'declared-horizon-infeasible'
      )
        return { status: 'capacity-proof-unresolved' as const, scope, checks, frontier: null };
      continue;
    }
    candidates.push({
      capacity,
      peakEnvironmentQubits: e.schedule.peakEnvironmentQubits,
      makespanCycles: e.schedule.makespanCycles,
      schedule: e.schedule,
    });
  }
  const sorted = [...candidates].sort(
    (a, b) =>
      a.peakEnvironmentQubits - b.peakEnvironmentQubits ||
      a.makespanCycles - b.makespanCycles ||
      a.capacity - b.capacity,
  );
  const frontier: typeof candidates = [];
  let bestTime = Infinity;
  for (const e of sorted)
    if (e.makespanCycles < bestTime) {
      frontier.push(e);
      bestTime = e.makespanCycles;
    }
  return {
    status: 'complete-declared-environment-frontier' as const,
    scope,
    checks,
    reservedWork: work,
    frontier,
    quantumAdvantageClaimAllowed: false as const,
  };
}
