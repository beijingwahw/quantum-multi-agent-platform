import {
  selectCertifiedOperationalAdaptation,
  type CertifiedOperationalAdaptationSelectionRequest,
} from './certified-operational-adaptation-selection.js';

type Alternative = CertifiedOperationalAdaptationSelectionRequest['alternatives'][number];
export interface CertifiedOperationalAdaptationResourcePlanRequest extends Omit<
  CertifiedOperationalAdaptationSelectionRequest,
  'alternatives'
> {
  readonly alternatives: ReadonlyArray<
    Alternative & {
      readonly declaredResidentDataQubits: number;
      readonly declaredSwitchWorkspaceQubits: number;
      readonly declaredSwitchCycles: number;
      readonly declaredRecoveryCycles: number;
    }
  >;
  readonly otherResidentQubits: number;
  readonly maxTotalDeclaredQubits: number;
  readonly deadlineCycles: number;
}

/** Compare complete operational-adaptation witnesses with declared sequential
 * switch/recovery durations and workspace. Target data remain resident across
 * both; the certified recovery environment is charged in its own phase.
 * Minimum peak/qubit-cycles is only over the supplied finite alternatives. */
export function selectCertifiedOperationalAdaptationResourcePlan(
  input: CertifiedOperationalAdaptationResourcePlanRequest,
) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(r.alternatives.length, 1, 48) ||
    !safe(r.maxCandidateChecks, 1, 48) ||
    !safe(r.maxWorkPerCandidate, 1, 200000000) ||
    !safe(r.maxTotalWork, 1, 200000000) ||
    !safe(r.maxTotalDeclaredQubits, 0, 1000000) ||
    !safe(r.otherResidentQubits, 0, 1000000) ||
    !safe(r.deadlineCycles, 1, 1000000)
  )
    throw new RangeError('Invalid bounded declared operational adaptation resource plan');
  const scope =
    'minimum-declared-operational-code-switch-resource-plan-not-physical-fault-tolerant-layout' as const;
  const ids = new Set<string>();
  for (const a of r.alternatives) {
    if (
      typeof a.id !== 'string' ||
      !a.id.trim() ||
      ids.has(a.id) ||
      !safe(a.declaredResourceCost, 0, 1000000000) ||
      !safe(a.declaredResidentDataQubits, 1, 1000000) ||
      !safe(a.declaredSwitchWorkspaceQubits, 0, 1000000) ||
      !safe(a.declaredSwitchCycles, 1, 1000000) ||
      !safe(a.declaredRecoveryCycles, 1, 1000000)
    )
      throw new RangeError('Invalid declared operational resource witness');
    ids.add(a.id);
  }
  const checked: Array<{ id: string; status: string; peakQubits: number | null }> = [];
  const work = r.alternatives.length * r.maxWorkPerCandidate;
  if (r.alternatives.length > r.maxCandidateChecks || work > r.maxTotalWork)
    return {
      status: 'resource-candidate-budget-exhausted' as const,
      scope,
      checked,
      selected: null,
    };
  type Result = ReturnType<typeof selectCertifiedOperationalAdaptation>;
  type Plan = {
    id: string;
    peakDeclaredQubits: number;
    declaredQubitCycles: number;
    makespanCycles: number;
    residentQubits: number;
    constructedRecoveryEnvironmentQubits: number;
    declaredSwitchWorkspaceQubits: number;
    result: Result;
  };
  let best: Plan | null = null;
  for (const a of r.alternatives) {
    const result = selectCertifiedOperationalAdaptation({
      ...r,
      alternatives: [a],
      maxCandidateChecks: 1,
      maxTotalWork: r.maxWorkPerCandidate,
    });
    if (result.selected === null) {
      checked.push({ id: a.id, status: result.status, peakQubits: null });
      if (result.status !== 'no-declared-operational-witness-certified')
        return {
          status: 'resource-alternative-proof-unresolved' as const,
          scope,
          checked,
          selected: null,
        };
      continue;
    }
    const operational = result.selected.result;
    const recovery = operational.channel;
    if (recovery.status !== 'exact-adapted-transport-and-span-bound-channel-recovery-certified')
      throw new Error('Missing operational adapted channel proof');
    const d = operational.selection.transport.certificate.targetDimension;
    if (a.declaredResidentDataQubits < Math.ceil(Math.log2(d)))
      throw new RangeError('Declared resident data register cannot contain adapted code');
    const resident = r.otherResidentQubits + a.declaredResidentDataQubits,
      env = recovery.constructedRecoveryEnvironmentQubits,
      peak = resident + Math.max(env, a.declaredSwitchWorkspaceQubits),
      makespan = a.declaredSwitchCycles + a.declaredRecoveryCycles;
    const cycles =
      resident * makespan +
      a.declaredSwitchWorkspaceQubits * a.declaredSwitchCycles +
      env * a.declaredRecoveryCycles;
    if (peak > r.maxTotalDeclaredQubits || makespan > r.deadlineCycles) {
      checked.push({ id: a.id, status: 'declared-resource-deadline-infeasible', peakQubits: peak });
      continue;
    }
    checked.push({ id: a.id, status: 'resource-plan-certified', peakQubits: peak });
    const plan: Plan = {
      id: a.id,
      peakDeclaredQubits: peak,
      declaredQubitCycles: cycles,
      makespanCycles: makespan,
      residentQubits: resident,
      constructedRecoveryEnvironmentQubits: env,
      declaredSwitchWorkspaceQubits: a.declaredSwitchWorkspaceQubits,
      result,
    };
    if (
      best === null ||
      peak < best.peakDeclaredQubits ||
      (peak === best.peakDeclaredQubits &&
        (cycles < best.declaredQubitCycles ||
          (cycles === best.declaredQubitCycles && makespan < best.makespanCycles)))
    )
      best = plan;
  }
  if (best === null)
    return {
      status: 'no-declared-operational-resource-plan-feasible' as const,
      scope,
      checked,
      selected: null,
    };
  return {
    status: 'minimum-declared-operational-resource-plan-certified' as const,
    scope,
    checked,
    reservedWork: work,
    selected: best,
    quantumAdvantageClaimAllowed: false as const,
  };
}
