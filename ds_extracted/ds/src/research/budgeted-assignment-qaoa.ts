/** Explicit opt-in finite-shot simulator experiment for assignment QAOA. */
import { createHash } from 'node:crypto';
import { mulberry32 } from '../utils/rng.js';
import {
  assignmentObjectiveDigest,
  computeEnergies,
  decodeAssignment,
  isValidAssignment,
  qaoaCircuitDigest,
  QuantumStateVector,
  type AssignmentProblem,
  type QaoaCircuitProvenance,
} from '../core/quantum-optimizer.js';
import {
  exactQpuWelfareModel,
  roundedQpuWelfare,
  snapshotAssignmentProblem,
} from '../core/qpu/exact-assignment-welfare.js';
import {
  normalizedEnergies,
  prepareProbabilitySampler,
  assertUnitStateProbabilityMass,
} from '../core/solver-common.js';
import {
  optimizeBudgetedVariational,
  type BudgetedVariationalRequest,
  type BudgetedVariationalReport,
  type VariationalObjectiveEvaluator,
} from './budgeted-variational-optimizer.js';
export interface BudgetedAssignmentQaoaRequest extends Omit<
  BudgetedVariationalRequest,
  'initial' | 'bounds' | 'evidenceOrigin'
> {
  readonly layers: number;
  readonly angleMode?: 'layer' | 'multi';
  readonly initialAngles?: readonly number[];
  readonly maxSimulatorWork?: number;
}
export interface ObservedBudgetedAssignment {
  readonly bits: number;
  readonly assignment: readonly number[];
  readonly occurrences: number;
  readonly energy: number;
  readonly welfare: number;
  readonly exactWelfareNumerator: string;
}
export interface BudgetedAssignmentQaoaReport {
  readonly engine: 'qaoa';
  readonly objectiveModel: 'hardware-qubo';
  readonly evidenceOrigin: 'simulated';
  readonly layers: number;
  readonly angles: number[];
  readonly circuitProvenance: QaoaCircuitProvenance;
  readonly optimizer: BudgetedVariationalReport;
  readonly observedFinalShots: number;
  readonly observedFinalHistogram: ReadonlyArray<{ readonly bits: string; readonly count: number }>;
  readonly finalValidationExecutionId: string | null;
  readonly observedFeasibleShots: number;
  readonly observedBestFeasible: ObservedBudgetedAssignment | null;
  readonly offlineNoiselessExpectation: number | null;
  readonly offlineNoiselessFeasibleMass: number | null;
  readonly offlineNoiselessHardOptimalMass: number | null;
  /** Floating circuit energy is distinct from the exact hard objective. */
  readonly enumeratedHardFeasibleEnergyMinimum: number | null;
  readonly enumeratedHardFeasibleWelfare: {
    readonly numerator: string;
    readonly exponent2: -1074;
  } | null;
  readonly finalValidationComplete: boolean;
  readonly quantumAdvantageClaimAllowed: false;
}
/** Bind final reserved histogram to the simulated circuit and evaluation sequence.
 * This is an integrity identifier, not a cryptographic attestation of hardware. */
export function budgetedFinalValidationDigest(
  circuitDigest: string,
  optimizer: BudgetedVariationalReport,
  histogram: BudgetedAssignmentQaoaReport['observedFinalHistogram'],
): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        circuitDigest,
        method: optimizer.method,
        validation: optimizer.records
          .filter((r) => r.phase === 'validate-final')
          .map((r) => [r.sequence, r.seed, r.requestedShots, r.artifactId]),
        histogram,
      }),
    )
    .digest('hex');
}
/** Re-evaluate the declared deterministic final simulator population.
 * Internal reproducibility only, not authentication or hardware evidence. */
export function replayBudgetedFinalHistogram(
  problem: AssignmentProblem,
  provenance: QaoaCircuitProvenance,
  angles: readonly number[],
  records: BudgetedVariationalReport['records'],
): BudgetedAssignmentQaoaReport['observedFinalHistogram'] {
  const n = problem.taskIds.length * problem.agentIds.length,
    layers = provenance.layers,
    mode = provenance.angleMode;
  if (
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 14 ||
    provenance.nqubits !== n ||
    !Number.isSafeInteger(layers) ||
    layers < 1 ||
    layers > 16 ||
    !['layer', 'multi'].includes(mode) ||
    angles.length !== layers * (mode === 'layer' ? 2 : 1 + n) ||
    !angles.every(Number.isFinite)
  )
    throw new RangeError('Invalid bounded final circuit replay');
  const final = records.filter((r) => r.phase === 'validate-final');
  let shots = 0;
  for (const r of final) {
    if (
      !Number.isSafeInteger(r.requestedShots) ||
      r.requestedShots <= 0 ||
      !Number.isSafeInteger(shots + r.requestedShots) ||
      !Number.isSafeInteger(r.seed) ||
      r.seed < 0 ||
      r.seed > 0xffffffff
    )
      throw new RangeError('Invalid final replay shot count or seed');
    shots += r.requestedShots;
  }
  const dim = 2 ** n;
  if (
    shots < 1 ||
    dim * layers * (n + 1) + dim * shots + dim * (n + problem.couplings.size + 1) > 20_000_000
  )
    throw new RangeError('Final simulator replay work budget exceeded');
  const info = computeEnergies(problem, 'hardware-qubo');
  if (!Object.is(info.max - info.min, provenance.normalizationSpan))
    throw new RangeError('Final simulator replay normalization mismatch');
  const energy = normalizedEnergies(info.energies, info.min, info.max, 1),
    circuit = new QuantumStateVector(n);
  circuit.setUniformSuperposition();
  for (let l = 0; l < layers; l++) {
    circuit.applyCostPhase(angles[l]!, energy);
    if (mode === 'multi')
      circuit.applyMixerAngles(angles.slice(layers + l * n, layers + (l + 1) * n));
    else circuit.applyMixer(angles[layers + l]!);
  }
  const probs = circuit.probabilities(),
    sampler = prepareProbabilitySampler(probs),
    counts = new Map<number, number>();
  assertUnitStateProbabilityMass(sampler.mass);
  for (const r of final) {
    const rng = mulberry32(r.seed);
    for (let j = 0; j < r.requestedShots; j++) {
      const bits = sampler.sample(rng);
      counts.set(bits, (counts.get(bits) ?? 0) + 1);
    }
  }
  return [...counts]
    .sort(([a], [b]) => a - b)
    .map(([bits, count]) => ({
      bits: Array.from({ length: n }, (_, i) => String((bits >> i) & 1)).join(''),
      count,
    }));
}

/** The generic optimizer consumes user-budgeted simulated shots. Only fresh
 * final held-out bitstrings can enter the observed feasible recommendation;
 * no invalid shot is "repaired" and labeled as measured. One separately
 * declared offline exact statevector evaluation and the bounded exhaustive
 * hard optimum provide diagnostic classical evidence.
 */
export async function optimizeAssignmentQaoaBudgeted(
  input: AssignmentProblem,
  request: BudgetedAssignmentQaoaRequest,
): Promise<BudgetedAssignmentQaoaReport> {
  const problem = snapshotAssignmentProblem(input),
    q = { ...request };
  const n = problem.taskIds.length * problem.agentIds.length,
    mode = q.angleMode ?? 'layer',
    declaredMode: unknown = mode,
    layers = q.layers,
    maxWork = q.maxSimulatorWork ?? 20_000_000;
  if (
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 14 ||
    !Number.isSafeInteger(layers) ||
    layers < 1 ||
    layers > 16 ||
    (declaredMode !== 'layer' && declaredMode !== 'multi') ||
    !Number.isSafeInteger(maxWork) ||
    maxWork < 1 ||
    maxWork > 20_000_000 ||
    !Number.isSafeInteger(q.maxEvaluations) ||
    q.maxEvaluations < 1 ||
    !Number.isSafeInteger(q.maxShots) ||
    q.maxShots < 1
  )
    throw new RangeError('Invalid bounded assignment QAOA experiment');
  const dim = 2 ** n,
    dimension = layers * (mode === 'layer' ? 2 : 1 + n);
  if (
    (q.maxEvaluations + 1) * dim * layers * (n + 1) +
      q.maxShots * dim +
      dim * (2 * n + 2 * problem.couplings.size + 1) >
    maxWork
  )
    throw new RangeError('Assignment QAOA simulator work budget exceeded');
  const info = computeEnergies(problem, 'hardware-qubo'),
    energies = normalizedEnergies(info.energies, info.min, info.max, 1),
    scratch = new QuantumStateVector(n);
  const initial = q.initialAngles
    ? Array.from(q.initialAngles)
    : [
        ...Array.from({ length: layers }, (_, j) => (0.6 * (j + 1)) / layers),
        ...Array.from(
          { length: dimension - layers },
          (_, i) => (0.7 * (layers - Math.floor(i / (mode === 'layer' ? 1 : n)))) / layers,
        ),
      ];
  if (initial.length !== dimension)
    throw new RangeError('Assignment QAOA initial angle layout mismatch');
  const bounds = Array.from({ length: dimension }, (_, i) =>
    i < layers ? { min: -Math.PI, max: Math.PI } : { min: -Math.PI / 2, max: Math.PI / 2 },
  );
  const valid = Array.from({ length: dim }, (_, i) =>
    isValidAssignment(
      problem,
      decodeAssignment(i, problem.taskIds.length, problem.agentIds.length),
    ),
  );
  const model = exactQpuWelfareModel(problem),
    hardWelfare = new Map<number, bigint>();
  let bestHard: number | null = null,
    bestWelfare: bigint | null = null;
  for (let i = 0; i < dim; i++)
    if (valid[i]) {
      const score = model.score(
        decodeAssignment(i, problem.taskIds.length, problem.agentIds.length),
      );
      hardWelfare.set(i, score);
      if (bestWelfare === null || score > bestWelfare) bestWelfare = score;
      if (bestHard === null || info.energies[i]! < bestHard) bestHard = info.energies[i]!;
    }
  function probabilities(angles: readonly number[]) {
    scratch.setUniformSuperposition();
    for (let l = 0; l < layers; l++) {
      scratch.applyCostPhase(angles[l]!, energies);
      if (mode === 'multi')
        scratch.applyMixerAngles(angles.slice(layers + l * n, layers + (l + 1) * n));
      else scratch.applyMixer(angles[layers + l]!);
    }
    return scratch.probabilities();
  }
  const finalCounts = new Map<number, number>();
  const evaluate: VariationalObjectiveEvaluator = (call) => {
    const probs = probabilities(call.parameters),
      sampler = prepareProbabilitySampler(probs),
      rng = mulberry32(call.seed),
      counts = new Map<number, number>();
    assertUnitStateProbabilityMass(sampler.mass);
    for (let s = 0; s < call.requestedShots; s++) {
      const bit = sampler.sample(rng),
        value = energies[bit]!;
      counts.set(value, (counts.get(value) ?? 0) + 1);
      if (call.phase === 'validate-final') finalCounts.set(bit, (finalCounts.get(bit) ?? 0) + 1);
    }
    return {
      artifactId: 'simulated-assignment-' + call.sequence,
      evidenceOrigin: 'simulated',
      outcomes: [...counts].map(([value, count]) => ({ value, count })),
    };
  };
  const optimizer = await optimizeBudgetedVariational(
      { ...q, initial, bounds, evidenceOrigin: 'simulated' },
      evaluate,
    ),
    angles = Array.from(optimizer.finalParameters);
  const provenance = {
    problemDigest: assignmentObjectiveDigest(problem, 'hardware-qubo'),
    objectiveModel: 'hardware-qubo' as const,
    angleMode: mode,
    layers,
    nqubits: n,
    normalizationSpan: info.max - info.min,
  };
  const circuitProvenance = { ...provenance, circuitDigest: qaoaCircuitDigest(provenance, angles) };
  let observedFinalShots = 0,
    observedFeasibleShots = 0,
    observedBestFeasible: ObservedBudgetedAssignment | null = null;
  const finalValidationComplete = optimizer.status === 'complete';
  for (const [bits, occurrences] of finalCounts) {
    observedFinalShots += occurrences;
    if (valid[bits]) {
      observedFeasibleShots += occurrences;
      if (finalValidationComplete) {
        const energy = info.energies[bits]!,
          assignment = decodeAssignment(bits, problem.taskIds.length, problem.agentIds.length);
        const score = hardWelfare.get(bits)!;
        if (
          observedBestFeasible === null ||
          score > BigInt(observedBestFeasible.exactWelfareNumerator) ||
          (score === BigInt(observedBestFeasible.exactWelfareNumerator) &&
            bits < observedBestFeasible.bits)
        ) {
          observedBestFeasible = {
            bits,
            assignment,
            occurrences,
            energy,
            welfare: roundedQpuWelfare(score),
            exactWelfareNumerator: score.toString(),
          };
        }
      }
    }
  }
  if (finalValidationComplete && observedFinalShots !== q.validationPairs * q.shotsPerEvaluation)
    throw new Error('Assignment final held-out count mismatch');
  let expectation: number | null = null,
    feasibleMass: number | null = null,
    optimalMass: number | null = null;
  // Never continue expensive offline scoring after cancellation/failure.
  if (finalValidationComplete) {
    const probs = probabilities(angles);
    expectation = 0;
    feasibleMass = 0;
    optimalMass = 0;
    for (let i = 0; i < dim; i++) {
      expectation += probs[i]! * info.energies[i]!;
      if (valid[i]) {
        feasibleMass += probs[i]!;
        if (hardWelfare.get(i) === bestWelfare) optimalMass += probs[i]!;
      }
    }
  }
  const observedFinalHistogram = [...finalCounts]
    .sort(([a], [b]) => a - b)
    .map(([bits, count]) => ({
      bits: Array.from({ length: n }, (_, i) => String((bits >> i) & 1)).join(''),
      count,
    }));
  const finalValidationExecutionId = finalValidationComplete
    ? budgetedFinalValidationDigest(
        circuitProvenance.circuitDigest,
        optimizer,
        observedFinalHistogram,
      )
    : null;
  return {
    engine: 'qaoa',
    objectiveModel: 'hardware-qubo',
    evidenceOrigin: 'simulated',
    layers,
    angles,
    circuitProvenance,
    optimizer,
    observedFinalShots,
    observedFinalHistogram,
    finalValidationExecutionId,
    observedFeasibleShots,
    observedBestFeasible,
    offlineNoiselessExpectation: expectation,
    offlineNoiselessFeasibleMass: feasibleMass,
    offlineNoiselessHardOptimalMass: optimalMass,
    enumeratedHardFeasibleEnergyMinimum: bestHard,
    enumeratedHardFeasibleWelfare:
      bestWelfare === null ? null : { numerator: bestWelfare.toString(), exponent2: -1074 },
    finalValidationComplete,
    quantumAdvantageClaimAllowed: false,
  };
}
