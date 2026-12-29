/** Fault-tolerant promotion gate: quality is insufficient without resource cost. */
import { exactBinary64Units } from '../utils/exact-binary64.js';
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

/**
 * An evidence-backed interval for FT resources. `upperCost` is the
 * conservative endpoint of a declared interval (for example, a 90% interval
 * obtained by propagating measured hardware error rates), not a simulator
 * prediction. Counts must not be lower than the nominal profile; probabilities
 * move in the conservative direction.
 */
export interface FaultTolerantCostEnvelope {
  readonly nominalCost: FaultTolerantCostProfile;
  readonly upperCost: FaultTolerantCostProfile;
  readonly confidenceLevel: number;
}

export interface FaultTolerantEnvelopeDecision extends FaultTolerantGateDecision {
  readonly confidenceLevel: number;
  readonly nominalEligible: boolean;
  readonly conservativeCost: FaultTolerantCostProfile;
}

/** Independent cost-model snapshots for structural uncertainty analysis. */
export interface FaultTolerantModelSnapshot {
  readonly modelId: string;
  readonly cost: FaultTolerantCostProfile;
}

export interface FaultTolerantModelDisagreement {
  readonly eligible: boolean;
  readonly reasons: readonly string[];
  readonly modelIds: readonly string[];
  /** Rounded display value; null means at least one count ratio is unbounded. */
  readonly maxCountRatio: number | null;
  readonly maxCountRatioExact: { readonly numerator: string; readonly denominator: string } | null;
  readonly unboundedCountKeys: readonly string[];
  readonly comparedCountKeys: readonly string[];
}

/**
 * Explicit network-side budget for modular FTQC. The model deliberately counts
 * one Bell-pair opportunity per remote logical two-qubit gate; callers must
 * scale `remoteLogicalTwoQubitGates` when their protocol consumes more than one
 * pair per operation. This is a capacity/fidelity gate, not a distributed
 * logical-error simulator.
 */
export interface DistributedFtNetworkProfile {
  readonly remoteLogicalTwoQubitGates: number;
  readonly executionCycles: number;
  readonly bellPairsPerCycle: number;
  readonly bellPairFidelity: number;
  readonly minBellPairFidelity: number;
}

export interface DistributedFtNetworkDecision {
  readonly eligible: boolean;
  readonly reasons: readonly string[];
  readonly requiredBellPairs: number;
  readonly availableBellPairs: number;
  /** Undefined ratio (positive demand with zero capacity) is null, including in serialized evidence. */
  readonly capacityUtilization: number | null;
}

function validateDistributedNetwork(profile: DistributedFtNetworkProfile): void {
  for (const key of [
    'remoteLogicalTwoQubitGates',
    'executionCycles',
    'bellPairsPerCycle',
  ] as const) {
    const value = profile[key];
    if (!Number.isSafeInteger(value) || value < 0 || (key === 'executionCycles' && value === 0)) {
      throw new RangeError(`Invalid distributed FT resource: ${key}`);
    }
  }
  for (const [name, value] of Object.entries({
    bellPairFidelity: profile.bellPairFidelity,
    minBellPairFidelity: profile.minBellPairFidelity,
  })) {
    if (!Number.isFinite(value) || value < 0 || value > 1) {
      throw new RangeError(`Invalid distributed FT probability: ${name}`);
    }
  }
}

/**
 * Gate a modular FTQC plan on Bell-pair capacity and a declared fidelity floor.
 * This keeps distributed-resource assumptions visible instead of hiding them
 * inside a monolithic physical-qubit estimate.
 */
export function evaluateDistributedFtNetwork(
  profile: DistributedFtNetworkProfile,
): DistributedFtNetworkDecision {
  validateDistributedNetwork(profile);
  const requiredBellPairs = profile.remoteLogicalTwoQubitGates;
  const availableBellPairs = profile.executionCycles * profile.bellPairsPerCycle;
  if (!Number.isSafeInteger(availableBellPairs))
    throw new RangeError('Bell-pair capacity exceeds safe integer range');
  const capacityUtilization =
    availableBellPairs === 0
      ? requiredBellPairs === 0
        ? 0
        : null
      : requiredBellPairs / availableBellPairs;
  const checks: Array<[boolean, string]> = [
    [requiredBellPairs <= availableBellPairs, 'bell-pair-capacity'],
    [profile.bellPairFidelity >= profile.minBellPairFidelity, 'bell-pair-fidelity'],
  ];
  return {
    eligible: checks.every(([ok]) => ok),
    reasons: checks.filter(([ok]) => !ok).map(([, label]) => label),
    requiredBellPairs,
    availableBellPairs,
    capacityUtilization,
  };
}

function validateProfile(
  cost: FaultTolerantCostProfile,
  budget: FaultTolerantBudget,
  approximationRatio: number,
): void {
  validateFaultTolerantCostProfile(cost);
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
    if (!Number.isSafeInteger(budget[budgetKey]) || budget[budgetKey] < 0)
      throw new RangeError(`Invalid fault-tolerant resource: ${key}`);
  }
  for (const [name, value] of Object.entries({
    maxPostselectionDiscardRate: budget.maxPostselectionDiscardRate,
    minSuccessProbability: budget.minSuccessProbability,
    minApproximationRatio: budget.minApproximationRatio,
    approximationRatio,
  })) {
    if (!Number.isFinite(value) || value < 0 || value > 1)
      throw new RangeError(`Invalid fault-tolerant probability: ${name}`);
  }
}

/** Validate a compiler-derived FT resource snapshot before it enters a ledger. */
export function validateFaultTolerantCostProfile(cost: FaultTolerantCostProfile): void {
  const counts = [
    'logicalQubits',
    'physicalQubits',
    'tGates',
    'physicalTwoQubitGates',
    'qecCycles',
    'rusAttempts',
  ] as const;
  for (const key of counts) {
    if (!Number.isSafeInteger(cost[key]) || cost[key] < 0)
      throw new RangeError(`Invalid fault-tolerant resource: ${key}`);
  }
  for (const [name, value] of Object.entries({
    postselectionDiscardRate: cost.postselectionDiscardRate,
    successProbability: cost.successProbability,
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

function validateCostEnvelope(envelope: FaultTolerantCostEnvelope): void {
  if (
    !Number.isFinite(envelope.confidenceLevel) ||
    envelope.confidenceLevel <= 0 ||
    envelope.confidenceLevel >= 1
  ) {
    throw new RangeError('Invalid FT uncertainty confidence level');
  }
  const countKeys = [
    'logicalQubits',
    'physicalQubits',
    'tGates',
    'physicalTwoQubitGates',
    'qecCycles',
    'rusAttempts',
  ] as const;
  for (const key of countKeys) {
    if (envelope.upperCost[key] < envelope.nominalCost[key]) {
      throw new RangeError(`FT uncertainty upper bound is below nominal: ${key}`);
    }
  }
  if (envelope.upperCost.postselectionDiscardRate < envelope.nominalCost.postselectionDiscardRate) {
    throw new RangeError('FT uncertainty upper bound is below nominal: postselectionDiscardRate');
  }
  if (envelope.upperCost.successProbability > envelope.nominalCost.successProbability) {
    throw new RangeError('FT uncertainty lower bound is above nominal: successProbability');
  }
}

/**
 * Promote an FT plan only when the conservative endpoint of an uncertainty
 * interval fits the budget. This is intentionally an evidence gate: it does
 * not infer a confidence interval or claim a quantum advantage.
 */
export function evaluateFaultTolerantEnvelope(
  envelope: FaultTolerantCostEnvelope,
  budget: FaultTolerantBudget,
  approximationRatio: number,
): FaultTolerantEnvelopeDecision {
  validateCostEnvelope(envelope);
  // Validate both endpoints, including all discrete/probability domains, even
  // when the nominal endpoint is already known to pass.
  validateProfile(envelope.nominalCost, budget, approximationRatio);
  validateProfile(envelope.upperCost, budget, approximationRatio);
  const nominalDecision = evaluateFaultTolerantGate(
    envelope.nominalCost,
    budget,
    approximationRatio,
  );
  const conservativeDecision = evaluateFaultTolerantGate(
    envelope.upperCost,
    budget,
    approximationRatio,
  );
  return {
    ...conservativeDecision,
    confidenceLevel: envelope.confidenceLevel,
    nominalEligible: nominalDecision.eligible,
    conservativeCost: { ...envelope.upperCost },
  };
}

/**
 * Gate structural disagreement across independent FT resource models.
 * This exposes model spread instead of silently selecting one estimator.
 * It is an evidence-comparison gate, not a probability distribution or an
 * assertion that any model is physically correct.
 */
export function evaluateFaultTolerantModelDisagreement(
  snapshots: readonly FaultTolerantModelSnapshot[],
  maxAllowedRatio: number,
): FaultTolerantModelDisagreement {
  if (snapshots.length < 2) {
    throw new RangeError('At least two FT resource models are required');
  }
  if (!Number.isFinite(maxAllowedRatio) || maxAllowedRatio < 1) {
    throw new RangeError('Maximum model disagreement ratio must be finite and at least one');
  }
  const seen = new Set<string>();
  for (const snapshot of snapshots) {
    if (
      typeof snapshot.modelId !== 'string' ||
      !snapshot.modelId.trim() ||
      seen.has(snapshot.modelId)
    ) {
      throw new RangeError('FT resource model IDs must be nonempty and unique');
    }
    seen.add(snapshot.modelId);
    validateFaultTolerantCostProfile(snapshot.cost);
  }
  const countKeys = [
    'logicalQubits',
    'physicalQubits',
    'tGates',
    'physicalTwoQubitGates',
    'qecCycles',
    'rusAttempts',
  ] as const;
  let high = 1n,
    low = 1n;
  const unboundedCountKeys: string[] = [];
  for (const key of countKeys) {
    let maximum = 0,
      minimum = Number.MAX_SAFE_INTEGER;
    for (const { cost } of snapshots) {
      maximum = Math.max(maximum, cost[key]);
      minimum = Math.min(minimum, cost[key]);
    }
    if (minimum === 0) {
      if (maximum > 0) unboundedCountKeys.push(key);
      continue;
    }
    const h = BigInt(maximum),
      l = BigInt(minimum);
    if (h * low > high * l) {
      high = h;
      low = l;
    }
  }
  const unbounded = unboundedCountKeys.length > 0;
  const exceedsBudget = high * (1n << 1074n) > low * exactBinary64Units(maxAllowedRatio);
  const reasons = unbounded || exceedsBudget ? ['model-disagreement'] : [];
  return {
    eligible: reasons.length === 0,
    reasons,
    modelIds: [...seen],
    maxCountRatio: unbounded ? null : Number(high) / Number(low),
    maxCountRatioExact: unbounded
      ? null
      : { numerator: high.toString(), denominator: low.toString() },
    unboundedCountKeys,
    comparedCountKeys: [...countKeys],
  };
}
