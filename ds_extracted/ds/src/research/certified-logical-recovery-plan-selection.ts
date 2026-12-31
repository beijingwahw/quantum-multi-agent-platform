import {
  certifyResidentRecoveryResourcePlan,
  type CertifiedResidentRecoveryResourcePlanRequest,
} from './certified-resident-recovery-resource-plan.js';
import type { CertifiedLogicalCircuitLedgerRequest } from './certified-logical-circuit-ledger.js';

export interface CertifiedLogicalRecoveryPlanSelectionRequest extends Omit<
  CertifiedResidentRecoveryResourcePlanRequest,
  'programs' | 'maxTotalWork'
> {
  readonly programs: ReadonlyArray<{
    readonly id: string;
    readonly intendedComposite: CertifiedLogicalCircuitLedgerRequest['intendedComposite'];
    readonly alternatives: ReadonlyArray<{
      readonly id: string;
      readonly circuit: Omit<CertifiedLogicalCircuitLedgerRequest, 'intendedComposite'>;
      readonly stageDurationCycles: readonly number[];
      readonly residentDataQubits: number;
    }>;
  }>;
  readonly maxCombinations: number;
  readonly maxWorkPerCombination: number;
  readonly maxTotalWork: number;
}

/** Exact choice over declared logically equivalent alternatives and resource
 * schedules. Target logical channel is fixed per program even when code or
 * noise representation varies. Unknown proof or budget prevents a minimum. */
export function selectCertifiedLogicalRecoveryPlan(
  input: CertifiedLogicalRecoveryPlanSelectionRequest,
) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(r.programs.length, 1, 4) ||
    !safe(r.maxCombinations, 1, 64) ||
    !safe(r.maxWorkPerCombination, 1, 200000000) ||
    !safe(r.maxTotalWork, 1, 200000000)
  )
    throw new RangeError('Invalid bounded certified logical recovery plan selection');
  const ids = new Set<string>();
  let population = 1;
  for (const p of r.programs) {
    if (
      typeof p.id !== 'string' ||
      !p.id.trim() ||
      ids.has(p.id) ||
      !safe(p.alternatives.length, 1, 16)
    )
      throw new RangeError('Invalid logical program alternative list');
    ids.add(p.id);
    population *= p.alternatives.length;
    const choices = new Set<string>();
    for (const a of p.alternatives) {
      if (typeof a.id !== 'string' || !a.id.trim() || choices.has(a.id))
        throw new RangeError('Invalid or duplicate logical alternative ID');
      choices.add(a.id);
    }
  }
  const scope =
    'minimum-over-declared-equivalent-logical-recovery-alternatives-and-resident-schedule-model-not-global-hardware-optimum' as const;
  const checked: Array<{
    alternatives: string[];
    status: string;
    declaredMinimumQubits: number | null;
  }> = [];
  type Winner = {
    alternatives: string[];
    plan: NonNullable<ReturnType<typeof certifyResidentRecoveryResourcePlan>['plan']>;
  };
  let best: Winner | null = null,
    work = 0;
  if (population > r.maxCombinations || population * r.maxWorkPerCombination > r.maxTotalWork)
    return {
      status: 'combination-budget-exhausted' as const,
      scope,
      checked,
      work,
      selected: null,
    };
  for (let k = 0; k < population; k++) {
    let index = k;
    const choices = r.programs.map((p) => {
      const a = p.alternatives[index % p.alternatives.length]!;
      index = Math.floor(index / p.alternatives.length);
      return a;
    });
    const alternatives = choices.map((a) => a.id);
    const plan = certifyResidentRecoveryResourcePlan({
      ...r,
      programs: r.programs.map((p, i) => {
        const a = choices[i]!;
        return {
          id: p.id,
          circuit: { ...a.circuit, intendedComposite: p.intendedComposite },
          stageDurationCycles: a.stageDurationCycles,
          residentDataQubits: a.residentDataQubits,
        };
      }),
      maxTotalWork: r.maxWorkPerCombination,
    });
    work += r.maxWorkPerCombination;
    checked.push({
      alternatives,
      status: plan.status,
      declaredMinimumQubits: plan.plan?.minimumTotalDeclaredQubits ?? null,
    });
    if (plan.plan === null) {
      if (
        plan.status !== 'resident-budget-infeasible' &&
        plan.status !== 'no-capacity-within-declared-limit'
      )
        return {
          status: 'alternative-proof-unresolved' as const,
          scope,
          checked,
          work,
          selected: null,
        };
      continue;
    }
    const candidate = plan.plan,
      previous = best?.plan;
    if (
      previous === undefined ||
      candidate.minimumTotalDeclaredQubits < previous.minimumTotalDeclaredQubits ||
      (candidate.minimumTotalDeclaredQubits === previous.minimumTotalDeclaredQubits &&
        (candidate.declaredQubitCycles < previous.declaredQubitCycles ||
          (candidate.declaredQubitCycles === previous.declaredQubitCycles &&
            candidate.makespanCycles < previous.makespanCycles)))
    )
      best = { alternatives, plan: candidate };
  }
  if (best === null)
    return {
      status: 'no-declared-combination-feasible' as const,
      scope,
      checked,
      work,
      selected: null,
    };
  return {
    status: 'minimum-declared-recovery-plan-certified' as const,
    scope,
    checked,
    work,
    selected: best,
  };
}
