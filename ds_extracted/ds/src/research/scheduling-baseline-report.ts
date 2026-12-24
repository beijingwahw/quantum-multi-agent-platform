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
  /** Must match the classical baseline; defaults to maximize. */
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
  /** False whenever the baseline is not a proven optimum or either result is infeasible. */
  readonly advantageClaimAllowed: boolean;
  readonly conclusion:
    'classical-baseline-wins' | 'quantum-matches-proven-optimum' | 'inconclusive';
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
  if (quantum.objectiveSense !== undefined && quantum.objectiveSense !== objectiveSense)
    throw new RangeError('baseline and quantum objectiveSense must match');
  if (baseline.objectiveBound !== undefined && !Number.isFinite(baseline.objectiveBound))
    throw new RangeError('baseline.objectiveBound must be finite');

  const objectiveGap =
    baseline.feasible && quantum.feasible
      ? baseline.objective === 0
        ? quantum.objective === 0
          ? 0
          : null
        : objectiveSense === 'maximize'
          ? (baseline.objective - quantum.objective) / Math.abs(baseline.objective)
          : (quantum.objective - baseline.objective) / Math.abs(baseline.objective)
      : null;
  const quantumMatchesProvenOptimum =
    baseline.feasible &&
    quantum.feasible &&
    baseline.provenOptimal &&
    (objectiveSense === 'maximize'
      ? quantum.objective >= baseline.objective
      : quantum.objective <= baseline.objective);
  const advantageClaimAllowed =
    quantumMatchesProvenOptimum && quantum.wallClockMs < baseline.wallClockMs;
  const conclusion =
    !baseline.feasible || !quantum.feasible
      ? 'inconclusive'
      : baseline.provenOptimal &&
          (objectiveSense === 'maximize'
            ? quantum.objective < baseline.objective
            : quantum.objective > baseline.objective)
        ? 'classical-baseline-wins'
        : quantumMatchesProvenOptimum
          ? 'quantum-matches-proven-optimum'
          : 'inconclusive';
  return {
    baseline,
    quantum,
    objectiveGap,
    quantumMatchesProvenOptimum,
    advantageClaimAllowed,
    conclusion,
  };
}
