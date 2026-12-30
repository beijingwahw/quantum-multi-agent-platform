import {
  scheduleCertifiedRecoveryEnvironments,
  type CertifiedRecoveryEnvironmentScheduleRequest,
} from './certified-recovery-environment-schedule.js';

export interface MinimumRecoveryEnvironmentCapacityRequest extends Omit<
  CertifiedRecoveryEnvironmentScheduleRequest,
  'sharedEnvironmentQubits' | 'maxHorizonCycles' | 'maxTotalWork'
> {
  readonly deadlineCycles: number;
  readonly maxEnvironmentQubits: number;
  readonly maxCandidateChecks: number;
  readonly maxWorkPerCandidate: number;
  readonly maxTotalWork: number;
}

/** Bounded exact monotonic capacity search for the declared integer-clock
 * schedule. A lower capacity is excluded only by completed infeasibility
 * evidence; any budget or program proof failure withholds minimum. */
export function selectMinimumRecoveryEnvironmentCapacity(
  input: MinimumRecoveryEnvironmentCapacityRequest,
) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(r.deadlineCycles, 1, 512) ||
    !safe(r.maxEnvironmentQubits, 0, 64) ||
    !safe(r.maxCandidateChecks, 1, 16) ||
    !safe(r.maxWorkPerCandidate, 1, 200000000) ||
    !safe(r.maxTotalWork, 1, 200000000)
  )
    throw new RangeError('Invalid bounded recovery capacity selection');
  const scope =
    'minimum-shared-environment-capacity-for-declared-clock-deadline-not-physical-qubit-optimum' as const;
  const checked: Array<{ capacity: number; status: string; makespan: number | null }> = [];
  let work = 0,
    lo = -1,
    hi = r.maxEnvironmentQubits;
  type Report = ReturnType<typeof scheduleCertifiedRecoveryEnvironments>;
  const check = (capacity: number) => {
    if (checked.length === r.maxCandidateChecks || r.maxWorkPerCandidate > r.maxTotalWork - work)
      return null;
    work += r.maxWorkPerCandidate;
    const result = scheduleCertifiedRecoveryEnvironments({
      ...r,
      sharedEnvironmentQubits: capacity,
      maxHorizonCycles: r.deadlineCycles,
      maxTotalWork: r.maxWorkPerCandidate,
    });
    checked.push({
      capacity,
      status: result.status,
      makespan: result.schedule?.makespanCycles ?? null,
    });
    return result;
  };
  const excluded = (v: Report) =>
    v.status === 'environment-capacity-infeasible' || v.status === 'declared-horizon-infeasible';
  const top = check(hi);
  if (top === null)
    return {
      status: 'capacity-search-budget-exhausted' as const,
      scope,
      checked,
      work,
      selected: null,
    };
  if (excluded(top))
    return {
      status: 'no-capacity-within-declared-limit' as const,
      scope,
      checked,
      work,
      selected: null,
    };
  if (top.status !== 'minimum-declared-makespan-certified')
    return { status: 'candidate-not-certified' as const, scope, checked, work, selected: null };
  let selected: Report = top;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2),
      result = check(mid);
    if (result === null)
      return {
        status: 'capacity-search-budget-exhausted' as const,
        scope,
        checked,
        work,
        selected: null,
      };
    if (excluded(result)) lo = mid;
    else if (result.status === 'minimum-declared-makespan-certified') {
      hi = mid;
      selected = result;
    } else
      return { status: 'candidate-not-certified' as const, scope, checked, work, selected: null };
  }
  return {
    status: 'minimum-declared-environment-capacity-certified' as const,
    scope,
    checked,
    work,
    selected: {
      environmentQubits: hi,
      largestExcludedCapacity: lo < 0 ? null : lo,
      schedule: selected.schedule,
    },
  };
}
