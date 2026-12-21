/** Fault-tolerant promotion gate: quality is insufficient without resource cost. */
export interface FaultTolerantCostProfile {
  readonly logicalQubits: number;
  readonly physicalQubits: number;
  readonly tGates: number;
  readonly physicalTwoQubitGates: number;
  readonly qecCycles: number;
  readonly rusAttempts: number;
  readonly postselectionDiscardRate: number;
  readonly successProbability: number;
}
export interface FaultTolerantBudget {
  readonly maxLogicalQubits: number;
  readonly maxPhysicalQubits: number;
  readonly maxTGates: number;
  readonly maxPhysicalTwoQubitGates: number;
  readonly maxQecCycles: number;
  readonly maxRusAttempts: number;
  readonly maxPostselectionDiscardRate: number;
  readonly minSuccessProbability: number;
  readonly minApproximationRatio: number;
}
export interface FaultTolerantGateDecision { readonly eligible: boolean; readonly reasons: readonly string[]; }
export function evaluateFaultTolerantGate(cost: FaultTolerantCostProfile, budget: FaultTolerantBudget, approximationRatio: number): FaultTolerantGateDecision {
  const checks: Array<[boolean, string]> = [
    [cost.logicalQubits <= budget.maxLogicalQubits, 'logical-qubits'],
    [cost.physicalQubits <= budget.maxPhysicalQubits, 'physical-qubits'],
    [cost.tGates <= budget.maxTGates, 'T-gates'],
    [cost.physicalTwoQubitGates <= budget.maxPhysicalTwoQubitGates, 'physical-2Q-gates'],
    [cost.qecCycles <= budget.maxQecCycles, 'QEC-cycles'],
    [cost.rusAttempts <= budget.maxRusAttempts, 'RUS-attempts'],
    [cost.postselectionDiscardRate <= budget.maxPostselectionDiscardRate, 'postselection-discard-rate'],
    [cost.successProbability >= budget.minSuccessProbability, 'success-probability'],
    [approximationRatio >= budget.minApproximationRatio, 'approximation-ratio'],
  ];
  const reasons = checks.filter(([ok]) => !ok).map(([, label]) => label);
  return { eligible: reasons.length === 0, reasons };
}
