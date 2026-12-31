import { isRoutingLabel, routingEdgeKey } from './routing-labels.js';

/** Compare already-produced scheduling circuits; this module does not compile or solve instances. */
export type SchedulingCompilerStrategy = 'penalty-qubo' | 'program' | 'structured-constraints';

export interface SchedulingCompilerMetrics {
  readonly qubits: number;
  readonly twoQubitGates: number;
  readonly depth: number;
  readonly routingSwaps: number;
  readonly compilationMs: number;
}

export interface SchedulingSemanticSample {
  /** Feasibility and score decoded from the candidate representation. */
  readonly feasible: boolean;
  readonly objective?: number;
}

export interface SchedulingCompilerRun {
  readonly strategy: SchedulingCompilerStrategy;
  /** Canonical ID of the target (including coupling map and gate basis). */
  readonly targetId: string;
  readonly metrics: SchedulingCompilerMetrics;
  readonly samples: ReadonlyMap<string, SchedulingSemanticSample>;
  readonly shots: number;
  readonly feasibleShots: number;
  readonly optimalShots: number;
}

export interface SchedulingCompilerFinding {
  readonly strategy: SchedulingCompilerStrategy;
  readonly validation: 'matches-fixture' | 'incomplete-fixture' | 'mismatch';
  readonly mismatches: readonly string[];
  readonly missing: readonly string[];
  readonly resourceDelta: SchedulingCompilerMetrics | null;
  readonly feasibleRate: number | null;
  readonly optimalRate: number | null;
  /** Wilson 95% interval for the feasible-shot proportion, when measured. */
  readonly feasibleRate95Ci: readonly [number, number] | null;
  /** Wilson 95% interval for the optimal-shot proportion, when measured. */
  readonly optimalRate95Ci: readonly [number, number] | null;
}

export interface CategoricalDistributionComparison {
  readonly totalVariation: number;
  readonly maxAbsoluteDifference: number;
  readonly equivalent: boolean;
}

/** Exact fixture outcomes keyed by declared preparation/measurement context. */
export interface CategoricalFixtureSuiteComparison {
  readonly equivalent: boolean;
  readonly missing: readonly string[];
  readonly unexpected: readonly string[];
  readonly mismatches: readonly string[];
  readonly comparisons: ReadonlyMap<string, CategoricalDistributionComparison>;
}

export type CompilerMetricKey = keyof SchedulingCompilerMetrics;

export interface CompilerPassContractDecision {
  readonly valid: boolean;
  readonly reasons: readonly string[];
  readonly metricDeltas: Readonly<Partial<Record<CompilerMetricKey, number>>>;
}

export interface CategoricalSampleComparison extends CategoricalDistributionComparison {
  /** Total shots represented by each empirical distribution. */
  readonly referenceShots: number;
  readonly candidateShots: number;
  /** One-sided upper confidence radius for the true TV distance. */
  readonly confidenceRadius: number;
  readonly confidence: number;
  readonly upperConfidenceBound: number;
  /** Requires a declared, complete outcome domain fixed before sampling. */
  readonly lowerConfidenceBound: number | null;
  readonly verdict: 'matches' | 'mismatch' | 'insufficient-evidence';
}

/** Static preflight profile used to avoid wasting hardware shots on risky circuits. */
export interface DifferentialExecutionProfile {
  readonly depth: number;
  readonly twoQubitGates: number;
  /** Declared mean two-qubit gate error rate, not an inferred device property. */
  readonly gateErrorRate: number;
  /** Target T1 relaxation time in milliseconds. */
  readonly t1Ms: number;
}

export interface DifferentialExecutionBudget {
  readonly maxDepth: number;
  readonly maxTwoQubitGates: number;
  readonly maxGateErrorRate: number;
  readonly minT1Ms: number;
}

export interface DifferentialExecutionDecision {
  readonly eligible: boolean;
  readonly reasons: readonly string[];
}

export interface QubitRoutingMapEntry {
  readonly logical: string;
  readonly physical: string;
}

export interface RoutedTwoQubitOperation {
  readonly logicalA: string;
  readonly logicalB: string;
  readonly physicalA: string;
  readonly physicalB: string;
}

export interface QubitRoutingCertificate {
  readonly mapping: readonly QubitRoutingMapEntry[];
  readonly couplingEdges: ReadonlyArray<readonly [string, string]>;
  readonly operations: readonly RoutedTwoQubitOperation[];
}

export interface QubitRoutingValidation {
  readonly valid: boolean;
  readonly reasons: readonly string[];
  readonly invalidOperationIndices: readonly number[];
}

const resourceKeys = ['qubits', 'twoQubitGates', 'depth', 'routingSwaps', 'compilationMs'] as const;

function validateDifferentialExecutionInput(
  profile: DifferentialExecutionProfile,
  budget: DifferentialExecutionBudget,
): void {
  for (const [name, value] of Object.entries({
    depth: profile.depth,
    twoQubitGates: profile.twoQubitGates,
    maxDepth: budget.maxDepth,
    maxTwoQubitGates: budget.maxTwoQubitGates,
  })) {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new RangeError(`Differential execution ${name} must be a safe non-negative integer`);
    }
  }
  for (const [name, value] of Object.entries({
    gateErrorRate: profile.gateErrorRate,
    maxGateErrorRate: budget.maxGateErrorRate,
  })) {
    if (!Number.isFinite(value) || value < 0 || value > 1) {
      throw new RangeError(`Differential execution ${name} must be within [0, 1]`);
    }
  }
  for (const [name, value] of Object.entries({
    t1Ms: profile.t1Ms,
    minT1Ms: budget.minT1Ms,
  })) {
    if (!Number.isFinite(value) || value <= 0) {
      throw new RangeError(`Differential execution ${name} must be finite and positive`);
    }
  }
}

/**
 * Filter differential tests using declared static hardware-risk bounds.
 * This is a shot-allocation gate, not an equivalence check or a performance claim.
 */
export function evaluateDifferentialExecutionGate(
  profile: DifferentialExecutionProfile,
  budget: DifferentialExecutionBudget,
): DifferentialExecutionDecision {
  validateDifferentialExecutionInput(profile, budget);
  const checks: Array<[boolean, string]> = [
    [profile.depth <= budget.maxDepth, 'depth'],
    [profile.twoQubitGates <= budget.maxTwoQubitGates, 'two-qubit-gates'],
    [profile.gateErrorRate <= budget.maxGateErrorRate, 'gate-error-rate'],
    [profile.t1Ms >= budget.minT1Ms, 'T1'],
  ];
  const reasons = checks.filter(([ok]) => !ok).map(([, reason]) => reason);
  return { eligible: reasons.length === 0, reasons };
}

/** Validate a compiler's qubit mapping/routing artifact against its coupling graph. */
export function validateQubitRoutingCertificate(
  certificate: QubitRoutingCertificate,
): QubitRoutingValidation {
  const reasons: string[] = [];
  const logicalToPhysical = new Map<string, string>();
  const physicalOwners = new Map<string, string>();
  for (const entry of certificate.mapping) {
    if (!isRoutingLabel(entry.logical) || !isRoutingLabel(entry.physical)) {
      reasons.push('mapping-empty-label');
      continue;
    }
    if (logicalToPhysical.has(entry.logical)) reasons.push('duplicate-logical-qubit');
    if (physicalOwners.has(entry.physical)) reasons.push('physical-qubit-alias');
    logicalToPhysical.set(entry.logical, entry.physical);
    physicalOwners.set(entry.physical, entry.logical);
  }
  const edges = new Set<string>();
  for (const edge of certificate.couplingEdges) {
    if (!isRoutingLabel(edge[0]) || !isRoutingLabel(edge[1]) || edge[0] === edge[1]) {
      reasons.push('invalid-coupling-edge');
      continue;
    }
    edges.add(routingEdgeKey(edge[0], edge[1]));
  }
  const invalidOperationIndices: number[] = [];
  certificate.operations.forEach((operation, index) => {
    const mappedA = logicalToPhysical.get(operation.logicalA);
    const mappedB = logicalToPhysical.get(operation.logicalB);
    if (
      !isRoutingLabel(operation.logicalA) ||
      !isRoutingLabel(operation.logicalB) ||
      !isRoutingLabel(operation.physicalA) ||
      !isRoutingLabel(operation.physicalB) ||
      operation.logicalA === operation.logicalB ||
      mappedA !== operation.physicalA ||
      mappedB !== operation.physicalB ||
      operation.physicalA === operation.physicalB ||
      !edges.has(routingEdgeKey(operation.physicalA, operation.physicalB))
    ) {
      invalidOperationIndices.push(index);
    }
  });
  if (invalidOperationIndices.length > 0) reasons.push('unroutable-two-qubit-operation');
  return {
    valid: reasons.length === 0,
    reasons: [...new Set(reasons)],
    invalidOperationIndices,
  };
}

function checkSample(sample: SchedulingSemanticSample): void {
  if (
    typeof sample.feasible !== 'boolean' ||
    (sample.feasible && !Number.isFinite(sample.objective))
  ) {
    throw new RangeError('Feasible fixture samples require a finite objective');
  }
}

/**
 * Conservative finite-shot uncertainty for a Bernoulli proportion.
 * Wilson intervals remain defined at 0% and 100%, unlike normal intervals.
 */
function wilson95(successes: number, trials: number): readonly [number, number] | null {
  if (trials === 0) return null;
  const z = 1.959963984540054;
  const p = successes / trials;
  const denominator = 1 + (z * z) / trials;
  const centre = (p + (z * z) / (2 * trials)) / denominator;
  const halfWidth =
    (z / denominator) * Math.sqrt((p * (1 - p)) / trials + (z * z) / (4 * trials * trials));
  return [Math.max(0, centre - halfWidth), Math.min(1, centre + halfWidth)];
}

/**
 * Compare two measured output distributions without silently dropping outcomes.
 * Both maps must contain probabilities summing to one; absent categories count as zero.
 */
export function compareCategoricalDistributions(
  reference: ReadonlyMap<string, number>,
  candidate: ReadonlyMap<string, number>,
  tolerance = 0,
): CategoricalDistributionComparison {
  if (
    reference.size === 0 ||
    candidate.size === 0 ||
    !Number.isFinite(tolerance) ||
    tolerance < 0
  ) {
    throw new RangeError('Expected nonempty distributions and a nonnegative finite tolerance');
  }
  const validate = (distribution: ReadonlyMap<string, number>): number => {
    let total = 0;
    for (const [outcome, probability] of distribution) {
      if (!outcome || !Number.isFinite(probability) || probability < 0 || probability > 1) {
        throw new RangeError('Distribution probabilities must be finite and within [0, 1]');
      }
      total += probability;
    }
    if (!Number.isFinite(total) || Math.abs(total - 1) > 1e-9) {
      throw new RangeError('Distribution probabilities must sum to one');
    }
    return total;
  };
  validate(reference);
  validate(candidate);
  const outcomes = new Set([...reference.keys(), ...candidate.keys()]);
  let l1 = 0;
  let maxAbsoluteDifference = 0;
  for (const outcome of outcomes) {
    const difference = Math.abs((reference.get(outcome) ?? 0) - (candidate.get(outcome) ?? 0));
    l1 += difference;
    maxAbsoluteDifference = Math.max(maxAbsoluteDifference, difference);
  }
  const totalVariation = l1 / 2;
  return {
    totalVariation,
    maxAbsoluteDifference,
    equivalent: totalVariation <= tolerance,
  };
}

/**
 * Compare every declared fixture, including phase-sensitive measurement contexts.
 * Fixture IDs must identify the same input, observation basis and output encoding.
 * This is finite test coverage, not a proof of general circuit equivalence.
 */
export function compareCategoricalFixtureSuite(
  reference: ReadonlyMap<string, ReadonlyMap<string, number>>,
  candidate: ReadonlyMap<string, ReadonlyMap<string, number>>,
  tolerance = 0,
): CategoricalFixtureSuiteComparison {
  if (reference.size === 0 || !Number.isFinite(tolerance) || tolerance < 0 || tolerance > 1) {
    throw new RangeError('Expected nonempty fixture suite and tolerance in [0, 1]');
  }
  const comparisons = new Map<string, CategoricalDistributionComparison>();
  const missing: string[] = [];
  const unexpected: string[] = [];
  const mismatches: string[] = [];
  for (const [id, distribution] of reference) {
    if (!id) throw new RangeError('Fixture IDs must be nonempty');
    const actual = candidate.get(id);
    if (!actual) {
      missing.push(id);
      continue;
    }
    const comparison = compareCategoricalDistributions(distribution, actual, tolerance);
    comparisons.set(id, comparison);
    if (!comparison.equivalent) mismatches.push(id);
  }
  for (const id of candidate.keys()) {
    if (!id) throw new RangeError('Fixture IDs must be nonempty');
    if (!reference.has(id)) unexpected.push(id);
  }
  return {
    equivalent: missing.length === 0 && unexpected.length === 0 && mismatches.length === 0,
    missing,
    unexpected,
    mismatches,
    comparisons,
  };
}

/**
 * Metamorphic differential check for output relabelings (for example, a
 * qubit permutation). Unlisted outcomes keep their labels; mapped outcomes
 * must remain injective so a malformed relation cannot hide probability mass.
 */
export function compareCategoricalUnderRelabeling(
  reference: ReadonlyMap<string, number>,
  candidate: ReadonlyMap<string, number>,
  relabel: ReadonlyMap<string, string>,
  tolerance = 0,
): CategoricalDistributionComparison {
  if (relabel.size === 0) {
    throw new RangeError('Metamorphic relabeling must contain at least one mapping');
  }
  const transformed = new Map<string, number>();
  const usedTargets = new Set<string>();
  for (const [outcome, probability] of reference) {
    const target = relabel.get(outcome) ?? outcome;
    if (!target || usedTargets.has(target)) {
      throw new RangeError('Metamorphic relabeling must be injective over reference outcomes');
    }
    usedTargets.add(target);
    transformed.set(target, probability);
  }
  for (const [source, target] of relabel) {
    if (!source || !target || !reference.has(source)) {
      throw new RangeError('Metamorphic relabeling references an unknown outcome');
    }
  }
  return compareCategoricalDistributions(transformed, candidate, tolerance);
}

/**
 * One-sided two-sample TV upper bound: the true maximizing event is fixed,
 * while empirical TV is the maximum over all events. Weighted Hoeffding thus
 * controls underestimation without conditioning on the observed categories.
 * A predeclared complete alphabet enables a lower bound via a union over all
 * its subsets. Split alpha if reporting both bounds. Only independent IID
 * draws from fixed distributions are covered; not general circuit equivalence.
 */
export function compareCategoricalSamples(
  reference: ReadonlyMap<string, number>,
  candidate: ReadonlyMap<string, number>,
  tolerance = 0,
  confidence = 0.95,
  outcomeDomain?: readonly string[],
): CategoricalSampleComparison {
  if (
    reference.size === 0 ||
    candidate.size === 0 ||
    !Number.isFinite(tolerance) ||
    tolerance < 0 ||
    tolerance > 1 ||
    !Number.isFinite(confidence) ||
    confidence <= 0 ||
    confidence >= 1
  ) {
    throw new RangeError(
      'Expected nonempty histograms, tolerance in [0, 1], and confidence in (0, 1)',
    );
  }
  const validate = (histogram: ReadonlyMap<string, number>): number => {
    let total = 0;
    for (const [outcome, count] of histogram) {
      if (!outcome || !Number.isSafeInteger(count) || count < 0) {
        throw new RangeError('Histogram counts must be safe nonnegative integers');
      }
      total += count;
    }
    if (!Number.isSafeInteger(total) || total <= 0) {
      throw new RangeError('Histogram must contain at least one shot');
    }
    return total;
  };
  const referenceShots = validate(reference);
  const candidateShots = validate(candidate);
  const observed = new Set([...reference.keys(), ...candidate.keys()]);
  const outcomes = outcomeDomain === undefined ? observed : new Set(outcomeDomain);
  if (
    outcomeDomain !== undefined &&
    (outcomes.size === 0 ||
      outcomes.size !== outcomeDomain.length ||
      outcomeDomain.some((key) => !key) ||
      [...observed].some((key) => !outcomes.has(key)))
  ) {
    throw new RangeError(
      'Outcome domain must be nonempty, unique, and contain every observed category',
    );
  }
  const referenceDistribution = new Map<string, number>();
  const candidateDistribution = new Map<string, number>();
  for (const outcome of outcomes) {
    referenceDistribution.set(outcome, (reference.get(outcome) ?? 0) / referenceShots);
    candidateDistribution.set(outcome, (candidate.get(outcome) ?? 0) / candidateShots);
  }
  const empirical = compareCategoricalDistributions(
    referenceDistribution,
    candidateDistribution,
    0,
  );
  const alpha = 1 - confidence;
  const tailAlpha = outcomeDomain === undefined ? alpha : alpha / 2;
  const varianceScale = (1 / referenceShots + 1 / candidateShots) / 2;
  const confidenceRadius = Math.min(1, Math.sqrt(varianceScale * Math.log(1 / tailAlpha)));
  const upperConfidenceBound = Math.min(1, empirical.totalVariation + confidenceRadius);
  const lowerConfidenceBound =
    outcomeDomain === undefined
      ? null
      : Math.max(
          0,
          empirical.totalVariation -
            Math.sqrt(varianceScale * (outcomes.size * Math.LN2 + Math.log(1 / tailAlpha))),
        );
  const equivalent = upperConfidenceBound <= tolerance;
  const verdict = equivalent
    ? 'matches'
    : lowerConfidenceBound !== null && lowerConfidenceBound > tolerance
      ? 'mismatch'
      : 'insufficient-evidence';
  return {
    ...empirical,
    referenceShots,
    candidateShots,
    confidenceRadius,
    confidence,
    upperConfidenceBound,
    lowerConfidenceBound,
    equivalent,
    verdict,
  };
}

/**
 * Validate a compiler-pass test contract: semantics must be preserved while
 * the pass must make the structural change its test declares. This mirrors
 * retromorphic testing without pretending that a fixture proves all programs.
 */
export function evaluateCompilerPassContract(
  before: SchedulingCompilerMetrics,
  after: SchedulingCompilerMetrics,
  outputComparison: Pick<CategoricalDistributionComparison, 'equivalent'>,
  expectedChangedMetrics: readonly CompilerMetricKey[],
): CompilerPassContractDecision {
  for (const metric of [before, after]) {
    for (const key of resourceKeys) {
      const value = metric[key];
      if (
        !Number.isFinite(value) ||
        value < 0 ||
        (key !== 'compilationMs' && !Number.isSafeInteger(value))
      ) {
        throw new RangeError(`Invalid compiler-pass metric: ${key}`);
      }
    }
  }
  if (expectedChangedMetrics.length === 0) {
    throw new RangeError('Compiler-pass contract requires at least one expected metric change');
  }
  const uniqueExpected = [...new Set(expectedChangedMetrics)];
  if (uniqueExpected.length !== expectedChangedMetrics.length) {
    throw new RangeError('Compiler-pass expected metrics must be unique');
  }
  const metricDeltas: Partial<Record<CompilerMetricKey, number>> = {};
  for (const key of resourceKeys) metricDeltas[key] = after[key] - before[key];
  const reasons: string[] = [];
  if (!outputComparison.equivalent) reasons.push('semantic-output-mismatch');
  for (const key of uniqueExpected) {
    if (!Object.hasOwn(metricDeltas, key))
      throw new RangeError(`Unknown compiler-pass metric: ${key}`);
    if (metricDeltas[key] === 0) reasons.push(`expected-metric-unchanged:${key}`);
  }
  return { valid: reasons.length === 0, reasons, metricDeltas };
}

/** A finite fixture is regression evidence, not proof of circuit equivalence on other inputs. */
export function compareSchedulingCompilers(
  fixture: ReadonlyMap<string, SchedulingSemanticSample>,
  runs: readonly SchedulingCompilerRun[],
  objectiveTolerance = 0,
): readonly SchedulingCompilerFinding[] {
  if (fixture.size === 0 || !Number.isFinite(objectiveTolerance) || objectiveTolerance < 0) {
    throw new RangeError('Expected a nonempty fixture and a nonnegative finite tolerance');
  }
  for (const sample of fixture.values()) checkSample(sample);

  const baseline = runs.find(({ strategy }) => strategy === 'penalty-qubo');
  if (!baseline?.targetId) throw new RangeError('A baseline with a target is required');
  const seen = new Set<SchedulingCompilerStrategy>();

  const validated = runs.map((run) => {
    if (run.targetId !== baseline.targetId || seen.has(run.strategy)) {
      throw new RangeError('Run strategies must be unique and use the baseline target');
    }
    seen.add(run.strategy);
    for (const key of resourceKeys) {
      const value = run.metrics[key];
      if (
        !Number.isFinite(value) ||
        value < 0 ||
        (key !== 'compilationMs' && !Number.isSafeInteger(value))
      ) {
        throw new RangeError(`Invalid compiler metric: ${key}`);
      }
    }
    if (
      ![run.shots, run.feasibleShots, run.optimalShots].every(
        (value) => Number.isSafeInteger(value) && value >= 0,
      ) ||
      run.optimalShots > run.feasibleShots ||
      run.feasibleShots > run.shots
    ) {
      throw new RangeError('Compiler shot counts violate optimal ≤ feasible ≤ total');
    }
    for (const sample of run.samples.values()) checkSample(sample);

    const missing: string[] = [];
    const mismatches: string[] = [];
    for (const [id, reference] of fixture) {
      const actual = run.samples.get(id);
      if (actual === undefined) {
        missing.push(id);
      } else if (
        actual.feasible !== reference.feasible ||
        (reference.feasible &&
          Math.abs(actual.objective! - reference.objective!) > objectiveTolerance)
      ) {
        mismatches.push(id);
      }
    }
    // Exact fixture alignment matters: an implementation must not silently
    // report a larger/different sample set as equivalent evidence.
    for (const id of run.samples.keys()) {
      if (!fixture.has(id)) mismatches.push(`unexpected:${id}`);
    }
    const validation =
      mismatches.length > 0
        ? 'mismatch'
        : missing.length > 0
          ? 'incomplete-fixture'
          : 'matches-fixture';
    return { run, validation, missing, mismatches } as const;
  });

  const baselineMatches = validated.some(
    ({ run, validation }) => run === baseline && validation === 'matches-fixture',
  );
  return validated.map(({ run, validation, mismatches, missing }) => {
    const { metrics, shots } = run;
    const comparable = validation === 'matches-fixture';
    const base = baseline.metrics;
    const resourceDelta =
      comparable && baselineMatches
        ? {
            qubits: metrics.qubits - base.qubits,
            twoQubitGates: metrics.twoQubitGates - base.twoQubitGates,
            depth: metrics.depth - base.depth,
            routingSwaps: metrics.routingSwaps - base.routingSwaps,
            compilationMs: metrics.compilationMs - base.compilationMs,
          }
        : null;
    return {
      strategy: run.strategy,
      validation,
      mismatches,
      missing,
      resourceDelta,
      feasibleRate: comparable && shots > 0 ? run.feasibleShots / shots : null,
      optimalRate: comparable && shots > 0 ? run.optimalShots / shots : null,
      feasibleRate95Ci: comparable ? wilson95(run.feasibleShots, shots) : null,
      optimalRate95Ci: comparable ? wilson95(run.optimalShots, shots) : null,
    };
  });
}
