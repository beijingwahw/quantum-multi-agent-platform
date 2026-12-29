/** Hard-feasible quality targets and finite-shot end-to-end solution-cost evidence. */
import { createHash } from 'node:crypto';
import {
  assignmentObjectiveDigest,
  decodeCouplingKey,
  validateAssignmentProblem,
  qaoaCircuitDigest,
  type AssignmentProblem,
} from '../core/quantum-optimizer.js';
import {
  budgetedFinalValidationDigest,
  type BudgetedAssignmentQaoaReport,
} from './budgeted-assignment-qaoa.js';
import { prepareAssignmentQuboMilp, exactBinary64Units } from './assignment-qubo-milp-evidence.js';
import { hardQuadraticAssignmentDigest } from './hard-quadratic-assignment-bound.js';
export interface AssignmentQualityTargetRequest {
  readonly problem: AssignmentProblem;
  /** Hard welfare is the default; compiled energy is a separately declared comparison. */
  readonly objectiveBasis?: 'hard-welfare' | 'compiled-energy';
  /** Required fraction of the best-to-worst range on hard-feasible states. */
  readonly approximationNumerator: number;
  readonly approximationDenominator: number;
  readonly maxStates?: number;
}
export interface AssignmentQualityTarget {
  readonly problemDigest: string;
  readonly objectiveBasis: 'hard-welfare' | 'compiled-energy';
  readonly targetDigest: string;
  readonly status: 'complete' | 'hard-infeasible' | 'budget-exhausted';
  readonly approximationNumerator: number;
  readonly approximationDenominator: number;
  readonly exactHardMinNumerator: string | null;
  readonly exactHardMaxNumerator: string | null;
  readonly exponent2: -1074;
  readonly hardFeasibleStates: number | null;
  readonly targetStates: number | null;
  readonly statesVisited: number;
  readonly uniformTargetSuccessProbability: number | null;
  readonly quantumAdvantageClaimAllowed: false;
}
export interface AssignmentTargetShotArtifact {
  readonly targetDigest: string;
  readonly evidenceOrigin: 'measured' | 'simulated' | 'synthetic';
  readonly executionId: string;
  /** Coordinate zero is the first character. No repaired bitstrings. */
  readonly outcomes: ReadonlyArray<{ readonly bits: string; readonly count: number }>;
}
export interface AssignmentSolutionCostProfile {
  readonly origin: 'measured' | 'simulated' | 'synthetic';
  readonly classicalPreparationMs: number;
  readonly compilationMs: number;
  readonly trainingMs: number;
  readonly validationMs: number;
  readonly trainingEvaluations: number;
  readonly trainingShots: number;
  readonly validationShots: number;
  readonly perShotQuantumMs: number;
  readonly perBatchOverheadMs: number;
  readonly perBatchQueueMs: number;
  readonly maxShotsPerBatch: number;
}
export interface AssignmentSolutionCostEstimate {
  readonly shots: number;
  readonly batches: number;
  readonly marginalMs: number;
  readonly inclusiveMs: number;
}
export interface AssignmentShotSolutionReport {
  readonly targetDigest: string;
  readonly executionId: string;
  readonly shots: number;
  readonly feasibleShots: number;
  readonly successShots: number;
  readonly empiricalSuccessProbability: number;
  readonly expectedShotsToFirstSuccess: number | null;
  readonly expectedShotsInterval: readonly [number | null, number | null];
  readonly successProbabilityInterval: readonly [number, number];
  readonly point: AssignmentSolutionCostEstimate | null;
  readonly optimistic: AssignmentSolutionCostEstimate | null;
  readonly conservative: AssignmentSolutionCostEstimate | null;
  readonly confidence: number;
  readonly confidenceFailureProbability: number;
  readonly confidenceMethod: 'kl-chernoff';
  readonly targetRunSuccessProbability: number;
  readonly costProfile: AssignmentSolutionCostProfile;
  readonly quantumAdvantageClaimAllowed: false;
}
const MAX_WORK = 5_000_000;
function prepare(q: AssignmentQualityTargetRequest) {
  const p = q.problem,
    n = p.taskIds.length * p.agentIds.length,
    maxStates = q.maxStates ?? 65536;
  const basis = q.objectiveBasis ?? 'hard-welfare',
    rawBasis: unknown = basis;
  if (
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 128 ||
    (rawBasis !== 'hard-welfare' && rawBasis !== 'compiled-energy') ||
    !Number.isSafeInteger(q.approximationNumerator) ||
    q.approximationNumerator < 0 ||
    !Number.isSafeInteger(q.approximationDenominator) ||
    q.approximationDenominator <= 0 ||
    q.approximationNumerator > q.approximationDenominator ||
    !Number.isSafeInteger(maxStates) ||
    maxStates < 1 ||
    maxStates > 1000000
  )
    throw new RangeError('Invalid bounded assignment quality target');
  if (basis === 'compiled-energy') {
    const model = prepareAssignmentQuboMilp(p);
    return {
      basis,
      problemDigest: model.problemDigest,
      n,
      maxStates,
      coefficients: model.linear.map(exactBinary64Units),
      terms: model.quadratic.map((t) => ({
        mask: (1n << BigInt(t.left)) | (1n << BigInt(t.right)),
        value: exactBinary64Units(t.coefficient),
      })),
      offset: exactBinary64Units(model.offset),
    };
  }
  validateAssignmentProblem(p);
  for (const ids of [p.taskIds, p.agentIds])
    if (ids.some((id) => typeof id !== 'string' || !id.trim()) || new Set(ids).size !== ids.length)
      throw new RangeError('Assignment hard objective requires distinct nonempty identity labels');
  return {
    basis,
    problemDigest: hardQuadraticAssignmentDigest(p),
    n,
    maxStates,
    coefficients: p.weights.flat().map((v) => -exactBinary64Units(v)),
    terms: [...p.couplings].map(([key, v]) => {
      const { q1, q2 } = decodeCouplingKey(key, n);
      return { mask: (1n << BigInt(q1)) | (1n << BigInt(q2)), value: -exactBinary64Units(v) };
    }),
    offset: 0n,
  };
}
type Prepared = ReturnType<typeof prepare>;
function energy(p: Prepared, bits: bigint): bigint {
  let e = p.offset;
  for (let i = 0; i < p.n; i++) if (bits & (1n << BigInt(i))) e += p.coefficients[i]!;
  for (const t of p.terms) if ((bits & t.mask) === t.mask) e += t.value;
  return e;
}
function mask(bits: string, n: number): bigint {
  if (typeof bits !== 'string' || bits.length !== n || !/^[01]+$/.test(bits))
    throw new RangeError('Invalid complete assignment bitstring');
  let out = 0n;
  for (let i = 0; i < n; i++) if (bits[i] === '1') out |= 1n << BigInt(i);
  return out;
}
function hardFeasible(problem: AssignmentProblem, bits: bigint): boolean {
  const m = problem.taskIds.length,
    n = problem.agentIds.length;
  const used = new Set<number>();
  for (let t = 0; t < m; t++) {
    let found = -1;
    for (let a = 0; a < n; a++)
      if (bits & (1n << BigInt(t * n + a))) {
        if (found >= 0 || problem.ineligible[t]![a]) return false;
        found = a;
      }
    if (found < 0 || used.has(found)) return false;
    used.add(found);
  }
  return true;
}
function success(e: bigint, min: bigint, max: bigint, num: number, den: number) {
  return BigInt(den) * (max - e) >= BigInt(num) * (max - min);
}
export function certifyAssignmentQualityTarget(
  q: AssignmentQualityTargetRequest,
): AssignmentQualityTarget {
  const p = prepare(q),
    count = 1n << BigInt(p.n),
    num = q.approximationNumerator,
    den = q.approximationDenominator;
  const common = {
    problemDigest: p.problemDigest,
    objectiveBasis: p.basis,
    approximationNumerator: num,
    approximationDenominator: den,
    exponent2: -1074 as const,
    quantumAdvantageClaimAllowed: false as const,
  };
  function digest(min: string | null, max: string | null, status: string) {
    return createHash('sha256')
      .update(
        JSON.stringify({
          version: 'assignment-quality-v2',
          objectiveBasis: p.basis,
          problemDigest: p.problemDigest,
          num,
          den,
          min,
          max,
          status,
        }),
      )
      .digest('hex');
  }
  if (count > BigInt(p.maxStates) || count * BigInt(p.n + p.terms.length + 1) > BigInt(MAX_WORK))
    return {
      ...common,
      targetDigest: digest(null, null, 'budget-exhausted'),
      status: 'budget-exhausted',
      exactHardMinNumerator: null,
      exactHardMaxNumerator: null,
      hardFeasibleStates: null,
      targetStates: null,
      statesVisited: 0,
      uniformTargetSuccessProbability: null,
    };
  let min: bigint | null = null,
    max: bigint | null = null;
  const energies: bigint[] = [];
  for (let i = 0; i < Number(count); i++) {
    const bits = BigInt(i);
    if (!hardFeasible(q.problem, bits)) continue;
    const e = energy(p, bits);
    energies.push(e);
    if (min === null || e < min) min = e;
    if (max === null || e > max) max = e;
  }
  if (min === null || max === null)
    return {
      ...common,
      targetDigest: digest(null, null, 'hard-infeasible'),
      status: 'hard-infeasible',
      exactHardMinNumerator: null,
      exactHardMaxNumerator: null,
      hardFeasibleStates: 0,
      targetStates: 0,
      statesVisited: Number(count),
      uniformTargetSuccessProbability: 0,
    };
  let targets = 0;
  for (const e of energies) if (success(e, min, max, num, den)) targets++;
  return {
    ...common,
    targetDigest: digest(min.toString(), max.toString(), 'complete'),
    status: 'complete',
    exactHardMinNumerator: min.toString(),
    exactHardMaxNumerator: max.toString(),
    hardFeasibleStates: energies.length,
    targetStates: targets,
    statesVisited: Number(count),
    uniformTargetSuccessProbability: targets / Number(count),
  };
}
/** KL-Chernoff inversion. For independent Bernoulli shots, each interval
 * endpoint is a conservative one-sided Chernoff bound; union alpha/2.
 * Boundary cases use exact analytic inversion and never infer p>0 from
 * zero successful shots. Bisection retains the outward bracket endpoints.
 */
function binomialInterval(k: number, n: number, alpha: number): [number, number] {
  const f = k / n,
    threshold = (Math.log(2) - Math.log(alpha)) / n;
  function kl(p: number): number {
    if (p <= 0) return f === 0 ? 0 : Infinity;
    if (p >= 1) return f === 1 ? 0 : Infinity;
    return (
      (f === 0 ? 0 : f * Math.log(f / p)) +
      (f === 1 ? 0 : (1 - f) * (Math.log1p(-f) - Math.log1p(-p)))
    );
  }
  let lo = 0,
    hi = f,
    lower = 0;
  if (k === n) lower = Math.exp(-threshold);
  else if (k !== 0) {
    for (let i = 0; i < 64; i++) {
      const m = (lo + hi) / 2;
      if (kl(m) > threshold) lo = m;
      else hi = m;
    }
    lower = lo;
  }
  lo = f;
  hi = 1;
  let upper = 1;
  if (k === 0) upper = -Math.expm1(-threshold);
  else if (k !== n) {
    for (let i = 0; i < 64; i++) {
      const m = (lo + hi) / 2;
      if (kl(m) > threshold) hi = m;
      else lo = m;
    }
    upper = hi;
  }
  // Numeric outward padding; the analytical bound, not a Gaussian CI.
  return [Math.max(0, lower - 8 * Number.EPSILON), Math.min(1, upper + 8 * Number.EPSILON)];
}
function costProfile(q: AssignmentSolutionCostProfile) {
  const origin: unknown = q.origin;
  if (origin !== 'measured' && origin !== 'simulated' && origin !== 'synthetic')
    throw new RangeError('Invalid solution cost origin');
  for (const x of [
    q.classicalPreparationMs,
    q.compilationMs,
    q.trainingMs,
    q.validationMs,
    q.perShotQuantumMs,
    q.perBatchOverheadMs,
    q.perBatchQueueMs,
  ])
    if (!Number.isFinite(x) || x < 0) throw new RangeError('Invalid solution time cost');
  for (const x of [q.trainingEvaluations, q.trainingShots, q.validationShots])
    if (!Number.isSafeInteger(x) || x < 0) throw new RangeError('Invalid training resource count');
  if (!Number.isSafeInteger(q.maxShotsPerBatch) || q.maxShotsPerBatch < 1)
    throw new RangeError('Invalid shot batch limit');
}
function estimate(
  p: number,
  confidence: number,
  q: AssignmentSolutionCostProfile,
): AssignmentSolutionCostEstimate | null {
  if (p <= 0) return null;
  let shots = 1;
  if (p < 1) {
    const logFailure = Math.log1p(-p),
      logTarget = Math.log1p(-confidence),
      required = logTarget / logFailure;
    if (!Number.isFinite(required) || required > Number.MAX_SAFE_INTEGER) return null;
    shots = Math.max(1, Math.ceil(required));
    // Guard the numerical logarithm/ceil boundary conservatively.
    if (shots * logFailure > logTarget - 8 * Number.EPSILON * Math.max(1, Math.abs(logTarget)))
      shots++;
  }
  if (!Number.isSafeInteger(shots)) return null;
  const perBatch = BigInt(q.maxShotsPerBatch),
    batches = Number((BigInt(shots) + perBatch - 1n) / perBatch),
    marginalMs = shots * q.perShotQuantumMs + batches * (q.perBatchOverheadMs + q.perBatchQueueMs),
    inclusiveMs =
      marginalMs + q.classicalPreparationMs + q.compilationMs + q.trainingMs + q.validationMs;
  if (!Number.isFinite(inclusiveMs)) return null;
  return { shots, batches, marginalMs, inclusiveMs };
}
/** Compute shots-to-target using a bounded exact hard-feasible reference, raw
 * observed complete bitstrings and separate measured/simulated cost origin.
 * Costs are declared and inclusive; no reuse/amortization is assumed.
 * Independent stationary repeated shots are a conditional sampling model.
 */
export function evaluateAssignmentShotSolution(
  q: AssignmentQualityTargetRequest,
  artifact: AssignmentTargetShotArtifact,
  cost: AssignmentSolutionCostProfile,
  alpha = 0.05,
  targetRunSuccessProbability = 0.99,
): AssignmentShotSolutionReport {
  const ref = certifyAssignmentQualityTarget(q),
    p = prepare(q);
  costProfile(cost);
  const origin: unknown = artifact.evidenceOrigin;
  if (
    ref.status !== 'complete' ||
    artifact.targetDigest !== ref.targetDigest ||
    typeof artifact.executionId !== 'string' ||
    !artifact.executionId.trim() ||
    (origin !== 'measured' && origin !== 'simulated' && origin !== 'synthetic') ||
    origin !== cost.origin ||
    !Number.isFinite(alpha) ||
    alpha <= 0 ||
    alpha >= 1 ||
    !Number.isFinite(targetRunSuccessProbability) ||
    targetRunSuccessProbability <= 0 ||
    targetRunSuccessProbability >= 1 ||
    artifact.outcomes.length < 1 ||
    artifact.outcomes.length * (p.n + p.terms.length + 1) > MAX_WORK
  )
    throw new RangeError('Invalid or unproved assignment shot-solution context');
  const min = BigInt(ref.exactHardMinNumerator!),
    max = BigInt(ref.exactHardMaxNumerator!),
    seen = new Set<string>();
  let total = 0,
    feasible = 0,
    successes = 0;
  for (const row of artifact.outcomes) {
    if (
      seen.has(row.bits) ||
      !Number.isSafeInteger(row.count) ||
      row.count < 0 ||
      !Number.isSafeInteger(total + row.count)
    )
      throw new RangeError('Invalid or duplicate assignment shot histogram');
    seen.add(row.bits);
    const bits = mask(row.bits, p.n);
    total += row.count;
    if (hardFeasible(q.problem, bits)) {
      feasible += row.count;
      if (success(energy(p, bits), min, max, q.approximationNumerator, q.approximationDenominator))
        successes += row.count;
    }
  }
  if (total === 0) throw new RangeError('Empty assignment shot population');
  if (cost.validationShots < total)
    throw new RangeError('Solution cost omits observed validation shots');
  const prob = successes / total,
    interval = binomialInterval(successes, total, alpha);
  return {
    targetDigest: ref.targetDigest,
    executionId: artifact.executionId,
    shots: total,
    feasibleShots: feasible,
    successShots: successes,
    empiricalSuccessProbability: prob,
    expectedShotsToFirstSuccess: prob > 0 ? 1 / prob : null,
    expectedShotsInterval: [
      interval[1] > 0 ? 1 / interval[1] : null,
      interval[0] > 0 ? 1 / interval[0] : null,
    ],
    successProbabilityInterval: interval,
    point: estimate(prob, targetRunSuccessProbability, cost),
    optimistic: estimate(interval[1], targetRunSuccessProbability, cost),
    conservative: estimate(interval[0], targetRunSuccessProbability, cost),
    confidence: 1 - alpha,
    confidenceFailureProbability: alpha,
    confidenceMethod: 'kl-chernoff',
    targetRunSuccessProbability,
    costProfile: { ...cost },
    quantumAdvantageClaimAllowed: false,
  };
}

/** Apply the hard-quality target to the actual reserved final simulator
 * histogram, with the exact source circuit identity and count consistency
 * checked. This does not invent a new shot population or accept repaired
 * assignments as measured samples. */
export function evaluateBudgetedAssignmentShotSolution(
  q: AssignmentQualityTargetRequest,
  report: BudgetedAssignmentQaoaReport,
  cost: AssignmentSolutionCostProfile,
  alpha = 0.05,
  targetRunSuccessProbability = 0.99,
): AssignmentShotSolutionReport {
  const p = report.circuitProvenance,
    declaredOrigin: unknown = report.evidenceOrigin;
  if (
    !report.finalValidationComplete ||
    report.optimizer.status !== 'complete' ||
    report.finalValidationExecutionId === null ||
    p.objectiveModel !== 'hardware-qubo' ||
    p.problemDigest !== assignmentObjectiveDigest(q.problem, 'hardware-qubo') ||
    p.circuitDigest !== qaoaCircuitDigest(p, report.angles) ||
    declaredOrigin !== 'simulated' ||
    report.finalValidationExecutionId !==
      budgetedFinalValidationDigest(
        p.circuitDigest,
        report.optimizer,
        report.observedFinalHistogram,
      )
  )
    throw new RangeError('Assignment budgeted final shot provenance incomplete or mismatched');
  const training = report.optimizer.records.filter((r) => r.phase === 'gradient'),
    validation = report.optimizer.records.filter((r) => r.phase !== 'gradient');
  if (
    cost.trainingEvaluations !== training.length ||
    cost.trainingShots !== training.reduce((s, r) => s + r.requestedShots, 0) ||
    cost.validationShots !== validation.reduce((s, r) => s + r.requestedShots, 0)
  )
    throw new RangeError(
      'Assignment budgeted cost profile does not account for all training and validation shots',
    );
  const target = certifyAssignmentQualityTarget(q);
  const evidence = evaluateAssignmentShotSolution(
    q,
    {
      targetDigest: target.targetDigest,
      evidenceOrigin: report.evidenceOrigin,
      executionId: report.finalValidationExecutionId,
      outcomes: report.observedFinalHistogram,
    },
    cost,
    alpha,
    targetRunSuccessProbability,
  );
  if (
    evidence.shots !== report.observedFinalShots ||
    evidence.feasibleShots !== report.observedFeasibleShots
  )
    throw new RangeError('Assignment budgeted final histogram disagrees with recorded counts');
  return evidence;
}
