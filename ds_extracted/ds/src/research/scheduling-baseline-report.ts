/**
 * Evidence contract for quantum scheduling comparisons.
 *
 * This is deliberately a report/evidence layer, not a pretend CP-SAT solver:
 * callers must provide a result from an actual classical optimizer and state
 * whether optimality was proven.  This prevents a sampled QAOA result from
 * being compared with an unbounded heuristic and then marketed as an
 * advantage.
 */
export type ClassicalBaselineKind = 'cp-sat' | 'milp' | 'exact-custom' | 'heuristic';
export type SchedulingObjectiveSense = 'maximize' | 'minimize';

export interface SchedulingBaselineResult {
  readonly backend: ClassicalBaselineKind;
  readonly objective: number;
  readonly provenOptimal: boolean;
  readonly wallClockMs: number;
  readonly feasible: boolean;
  /** Defaults to maximize for backwards compatibility. */
  readonly objectiveSense?: SchedulingObjectiveSense;
  readonly objectiveBound?: number;
  readonly metadata?: Readonly<Record<string, string | number | boolean>>;
}

export interface QuantumSchedulingResult {
  readonly objective: number;
  readonly feasible: boolean;
  /** Must match the classical baseline; inherits the baseline sense if omitted. */
  readonly objectiveSense?: SchedulingObjectiveSense;
  readonly wallClockMs: number;
  readonly resourceCost: Readonly<{
    logicalQubits?: number;
    physicalQubits?: number;
    twoQubitGates?: number;
    depth?: number;
  }>;
}

export interface SchedulingComparison {
  readonly baseline: SchedulingBaselineResult;
  readonly quantum: QuantumSchedulingResult;
  readonly objectiveGap: number | null;
  readonly quantumMatchesProvenOptimum: boolean;
  /** A diagnostic comparison alone cannot establish controlled equal-budget advantage. */
  readonly advantageClaimAllowed: boolean;
  readonly conclusion:
    | 'classical-baseline-wins'
    | 'quantum-matches-proven-optimum'
    | 'evidence-inconsistent'
    | 'inconclusive';
}

function isObjectiveSense(value: unknown): value is SchedulingObjectiveSense {
  return value === 'maximize' || value === 'minimize';
}

function finiteNonNegative(value: number, name: string): void {
  if (!Number.isFinite(value) || value < 0)
    throw new RangeError(`${name} must be finite and non-negative`);
}

function validateResourceCost(resourceCost: QuantumSchedulingResult['resourceCost']): void {
  for (const [name, value] of Object.entries(resourceCost)) {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new RangeError(`quantum.resourceCost.${name} must be a safe non-negative integer`);
    }
  }
}

/** Build a conservative, publication-safe comparison record. */
export function compareSchedulingResults(
  baseline: SchedulingBaselineResult,
  quantum: QuantumSchedulingResult,
): SchedulingComparison {
  finiteNonNegative(baseline.wallClockMs, 'baseline.wallClockMs');
  finiteNonNegative(quantum.wallClockMs, 'quantum.wallClockMs');
  validateResourceCost(quantum.resourceCost);
  if (!Number.isFinite(baseline.objective) || !Number.isFinite(quantum.objective))
    throw new RangeError('Objectives must be finite');
  const objectiveSense = baseline.objectiveSense ?? 'maximize';
  if (!isObjectiveSense(objectiveSense)) throw new RangeError('Invalid objectiveSense');
  if (quantum.objectiveSense !== undefined && quantum.objectiveSense !== objectiveSense)
    throw new RangeError('baseline and quantum objectiveSense must match');
  if (baseline.objectiveBound !== undefined && !Number.isFinite(baseline.objectiveBound))
    throw new RangeError('baseline.objectiveBound must be finite');

  const bothFeasible = baseline.feasible && quantum.feasible;
  const sign = objectiveSense === 'minimize' ? 1 : -1;
  const signedDifference = sign * (quantum.objective - baseline.objective);
  const rawGap = bothFeasible
    ? baseline.objective === 0
      ? quantum.objective === 0
        ? 0
        : null
      : signedDifference / Math.abs(baseline.objective)
    : null;
  const objectiveGap = rawGap !== null && Number.isFinite(rawGap) ? rawGap : null;
  const inconsistentBound =
    baseline.feasible &&
    baseline.objectiveBound !== undefined &&
    (sign * (baseline.objectiveBound - baseline.objective) > 0 ||
      (baseline.provenOptimal && baseline.objectiveBound !== baseline.objective));
  const contradictoryOptimum = bothFeasible && baseline.provenOptimal && signedDifference < 0;
  const quantumMatchesProvenOptimum =
    bothFeasible &&
    baseline.provenOptimal &&
    !inconsistentBound &&
    quantum.objective === baseline.objective;
  const conclusion =
    inconsistentBound || contradictoryOptimum
      ? 'evidence-inconsistent'
      : !bothFeasible
        ? 'inconclusive'
        : baseline.provenOptimal && signedDifference > 0
          ? 'classical-baseline-wins'
          : quantumMatchesProvenOptimum
            ? 'quantum-matches-proven-optimum'
            : 'inconclusive';
  // A faster single run is not an equal-budget, independently verified advantage.
  const advantageClaimAllowed = false;
  return {
    baseline,
    quantum,
    objectiveGap,
    quantumMatchesProvenOptimum,
    advantageClaimAllowed,
    conclusion,
  };
}
