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
export interface FaultTolerantGateDecision {
  readonly eligible: boolean;
  readonly reasons: readonly string[];
}
function validateProfile(
  cost: FaultTolerantCostProfile,
  budget: FaultTolerantBudget,
  approximationRatio: number,
): void {
  const counts = [
    'logicalQubits',
    'physicalQubits',
    'tGates',
    'physicalTwoQubitGates',
    'qecCycles',
    'rusAttempts',
  ] as const;
  for (const key of counts) {
    const budgetKey = `max${key[0]!.toUpperCase()}${key.slice(1)}` as keyof FaultTolerantBudget;
    if (
      !Number.isSafeInteger(cost[key]) ||
      cost[key] < 0 ||
      !Number.isSafeInteger(budget[budgetKey]) ||
      budget[budgetKey] < 0
    )
      throw new RangeError(`Invalid fault-tolerant resource: ${key}`);
  }
  for (const [name, value] of Object.entries({
    postselectionDiscardRate: cost.postselectionDiscardRate,
    successProbability: cost.successProbability,
    maxPostselectionDiscardRate: budget.maxPostselectionDiscardRate,
    minSuccessProbability: budget.minSuccessProbability,
    minApproximationRatio: budget.minApproximationRatio,
    approximationRatio,
  })) {
    if (!Number.isFinite(value) || value < 0 || value > 1)
      throw new RangeError(`Invalid fault-tolerant probability: ${name}`);
  }
}
export function evaluateFaultTolerantGate(
  cost: FaultTolerantCostProfile,
  budget: FaultTolerantBudget,
  approximationRatio: number,
): FaultTolerantGateDecision {
  validateProfile(cost, budget, approximationRatio);
  const checks: Array<[boolean, string]> = [
    [cost.logicalQubits <= budget.maxLogicalQubits, 'logical-qubits'],
    [cost.physicalQubits <= budget.maxPhysicalQubits, 'physical-qubits'],
    [cost.tGates <= budget.maxTGates, 'T-gates'],
    [cost.physicalTwoQubitGates <= budget.maxPhysicalTwoQubitGates, 'physical-2Q-gates'],
    [cost.qecCycles <= budget.maxQecCycles, 'QEC-cycles'],
    [cost.rusAttempts <= budget.maxRusAttempts, 'RUS-attempts'],
    [
      cost.postselectionDiscardRate <= budget.maxPostselectionDiscardRate,
      'postselection-discard-rate',
    ],
    [cost.successProbability >= budget.minSuccessProbability, 'success-probability'],
    [approximationRatio >= budget.minApproximationRatio, 'approximation-ratio'],
  ];
  const reasons = checks.filter(([ok]) => !ok).map(([, label]) => label);
  return { eligible: reasons.length === 0, reasons };
}
