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
  /** Global bound on the same optimization problem: lower for min, upper for max. */
  readonly objectiveBound?: number;
  readonly problemDigest?: string;
  readonly metadata?: Readonly<Record<string, string | number | boolean>>;
}

export interface QuantumSchedulingResult {
  readonly objective: number;
  readonly feasible: boolean;
  /** Must match the classical baseline; inherits the baseline sense if omitted. */
  readonly objectiveSense?: SchedulingObjectiveSense;
  readonly problemDigest?: string;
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
  /** Conditional additive suboptimality upper bound from the reported global bound (not verified here). */
  readonly quantumAbsoluteGapUpperBound: number | null;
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

function validBaselineKind(value: unknown): value is ClassicalBaselineKind {
  return (
    value === 'cp-sat' || value === 'milp' || value === 'exact-custom' || value === 'heuristic'
  );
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

/** Upward rounding for noninteger binary64 differences; preserve exact safe-integer gaps. */
function additiveGapUpper(high: number, low: number): number | null {
  const gap = high - low;
  if (!Number.isFinite(gap) || gap < 0) return null;
  if (
    gap === 0 ||
    high === 0 ||
    low === 0 ||
    (Number.isSafeInteger(high) && Number.isSafeInteger(low) && Number.isSafeInteger(gap))
  )
    return gap;
  const bits = new DataView(new ArrayBuffer(8));
  bits.setFloat64(0, gap);
  bits.setBigUint64(0, bits.getBigUint64(0) + 1n);
  const upper = bits.getFloat64(0);
  return Number.isFinite(upper) ? upper : null;
}

/** Build a conservative, publication-safe comparison record. */
export function compareSchedulingResults(
  baseline: SchedulingBaselineResult,
  quantum: QuantumSchedulingResult,
): SchedulingComparison {
  finiteNonNegative(baseline.wallClockMs, 'baseline.wallClockMs');
  finiteNonNegative(quantum.wallClockMs, 'quantum.wallClockMs');
  validateResourceCost(quantum.resourceCost);
  if (!validBaselineKind(baseline.backend))
    throw new RangeError('Invalid classical baseline backend');
  if (
    typeof baseline.feasible !== 'boolean' ||
    typeof quantum.feasible !== 'boolean' ||
    typeof baseline.provenOptimal !== 'boolean'
  ) {
    throw new RangeError('Scheduling feasibility and optimality flags must be boolean');
  }
  if (baseline.problemDigest !== undefined || quantum.problemDigest !== undefined) {
    if (
      typeof baseline.problemDigest !== 'string' ||
      !baseline.problemDigest.trim() ||
      baseline.problemDigest !== quantum.problemDigest
    ) {
      throw new RangeError('Scheduling problemDigest must be present and match on both results');
    }
  }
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
    baseline.objectiveBound !== undefined &&
    ((baseline.feasible && sign * (baseline.objectiveBound - baseline.objective) > 0) ||
      (quantum.feasible && sign * (baseline.objectiveBound - quantum.objective) > 0) ||
      (baseline.provenOptimal && baseline.objectiveBound !== baseline.objective));
  const contradictoryOptimum =
    baseline.provenOptimal && (!baseline.feasible || (bothFeasible && signedDifference < 0));
  const bound =
    baseline.objectiveBound ??
    (baseline.provenOptimal && baseline.feasible ? baseline.objective : undefined);
  const quantumAbsoluteGapUpperBound =
    bound !== undefined && quantum.feasible && !inconsistentBound && !contradictoryOptimum
      ? objectiveSense === 'minimize'
        ? additiveGapUpper(quantum.objective, bound)
        : additiveGapUpper(bound, quantum.objective)
      : null;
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
    quantumAbsoluteGapUpperBound,
    quantumMatchesProvenOptimum,
    advantageClaimAllowed,
    conclusion,
  };
}
