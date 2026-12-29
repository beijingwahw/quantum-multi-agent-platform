/** Fixed-budget stochastic variational optimization with held-out shot evidence. */
import { mulberry32 } from '../utils/rng.js';
export type BudgetedVariationalMethod = 'adam-spsa' | 'spsa' | 'adam-finite-difference';
export interface VariationalParameterBound {
  readonly min: number;
  readonly max: number;
}
export interface BudgetedVariationalRequest {
  readonly method: BudgetedVariationalMethod;
  readonly initial: readonly number[];
  readonly bounds: readonly VariationalParameterBound[];
  readonly maxEvaluations: number;
  readonly maxShots: number;
  readonly shotsPerEvaluation: number;
  readonly validationPairs: number;
  readonly seed: number;
  readonly learningRate: number;
  readonly probeRadius: number;
  readonly learningDecay?: number;
  readonly probeDecay?: number;
  readonly beta1?: number;
  readonly beta2?: number;
  readonly epsilon?: number;
  readonly alpha?: number;
  readonly evidenceOrigin: 'measured' | 'simulated' | 'synthetic';
  readonly signal?: AbortSignal;
}
export interface VariationalObjectiveCall {
  readonly parameters: readonly number[];
  readonly requestedShots: number;
  readonly seed: number;
  readonly sequence: number;
  readonly phase: 'gradient' | 'validate-initial' | 'validate-final';
}
export interface VariationalObjectiveMeasurement {
  readonly artifactId: string;
  readonly evidenceOrigin: 'measured' | 'simulated' | 'synthetic';
  /** Each outcome is a per-shot normalized loss in [0,1]; multiplicity is exact. */
  readonly outcomes: ReadonlyArray<{ readonly value: number; readonly count: number }>;
}
export interface VariationalEvaluationRecord extends VariationalObjectiveCall {
  readonly artifactId: string;
  readonly mean: number;
}
export interface VariationalHeldOutEvidence {
  readonly initialMean: number;
  readonly finalMean: number;
  readonly improvement: number;
  readonly improvementInterval: readonly [number, number];
  readonly shotsPerArm: number;
  readonly confidence: number;
  readonly conclusion: 'lower-final-loss' | 'higher-final-loss' | 'inconclusive';
}
export interface BudgetedVariationalReport {
  readonly method: BudgetedVariationalMethod;
  readonly status: 'complete' | 'aborted' | 'evaluation-failed';
  readonly reason: string | null;
  readonly iterations: number;
  readonly gradientCallsPerIteration: number;
  readonly attemptedEvaluations: number;
  readonly chargedShots: number;
  readonly actualEvaluations: number;
  readonly unusedEvaluations: number;
  readonly unusedShots: number;
  readonly initialParameters: readonly number[];
  readonly finalParameters: readonly number[];
  readonly effectiveInitialProbeRadius: number;
  readonly validation: VariationalHeldOutEvidence | null;
  readonly records: readonly VariationalEvaluationRecord[];
  readonly quantumAdvantageClaimAllowed: false;
}
export type VariationalObjectiveEvaluator = (
  request: VariationalObjectiveCall,
) => VariationalObjectiveMeasurement | Promise<VariationalObjectiveMeasurement>;
function clamp(x: number, min: number, max: number) {
  return Math.max(min, Math.min(max, x));
}
function prepare(q: BudgetedVariationalRequest) {
  const d = q.initial.length,
    method: unknown = q.method,
    origin: unknown = q.evidenceOrigin;
  const learningDecay = q.learningDecay ?? 0,
    probeDecay = q.probeDecay ?? 0,
    beta1 = q.beta1 ?? 0.9,
    beta2 = q.beta2 ?? 0.999,
    epsilon = q.epsilon ?? 1e-8,
    alpha = q.alpha ?? 0.05;
  if (
    (method !== 'adam-spsa' && method !== 'spsa' && method !== 'adam-finite-difference') ||
    (origin !== 'measured' && origin !== 'simulated' && origin !== 'synthetic') ||
    d < 1 ||
    d > 256 ||
    q.bounds.length !== d ||
    !Number.isSafeInteger(q.maxEvaluations) ||
    q.maxEvaluations < 2 ||
    q.maxEvaluations > 100000 ||
    q.maxEvaluations * d > 2_000_000 ||
    !Number.isSafeInteger(q.maxShots) ||
    q.maxShots < 1 ||
    !Number.isSafeInteger(q.shotsPerEvaluation) ||
    q.shotsPerEvaluation < 1 ||
    q.shotsPerEvaluation > 1_000_000 ||
    !Number.isSafeInteger(q.validationPairs) ||
    q.validationPairs < 1 ||
    q.validationPairs > 1000 ||
    !Number.isSafeInteger(q.seed) ||
    q.seed < 0 ||
    q.seed > 0xffffffff ||
    !Number.isFinite(q.learningRate) ||
    q.learningRate <= 0 ||
    !Number.isFinite(q.probeRadius) ||
    q.probeRadius <= 0 ||
    !Number.isFinite(learningDecay) ||
    learningDecay < 0 ||
    learningDecay > 2 ||
    !Number.isFinite(probeDecay) ||
    probeDecay < 0 ||
    probeDecay > 2 ||
    !Number.isFinite(beta1) ||
    beta1 < 0 ||
    beta1 >= 1 ||
    !Number.isFinite(beta2) ||
    beta2 < 0 ||
    beta2 >= 1 ||
    !Number.isFinite(epsilon) ||
    epsilon <= 0 ||
    !Number.isFinite(alpha) ||
    alpha <= 0 ||
    alpha >= 1
  )
    throw new RangeError('Invalid bounded variational optimizer request');
  let initialProbe = q.probeRadius;
  for (let i = 0; i < d; i++) {
    const b = q.bounds[i]!,
      x = q.initial[i]!;
    if (
      !Number.isFinite(b.min) ||
      !Number.isFinite(b.max) ||
      b.min >= b.max ||
      Math.max(Math.abs(b.min), Math.abs(b.max)) > 1e6 ||
      !Number.isFinite(x) ||
      x < b.min ||
      x > b.max
    )
      throw new RangeError('Invalid variational parameter bounds or starting point');
    initialProbe = Math.min(initialProbe, (b.max - b.min) / 4);
  }
  const maxCalls = Math.min(q.maxEvaluations, Math.floor(q.maxShots / q.shotsPerEvaluation)),
    validationCalls = 2 * q.validationPairs;
  if (maxCalls < validationCalls)
    throw new RangeError('Evaluation/shot budget cannot reserve held-out validation');
  return {
    d,
    learningDecay,
    probeDecay,
    beta1,
    beta2,
    epsilon,
    alpha,
    initialProbe,
    maxCalls,
    validationCalls,
    gradientCost: q.method === 'adam-finite-difference' ? 2 * d : 2,
  };
}
const isArray = (x: unknown): boolean => Array.isArray(x);
function measurementMean(
  q: BudgetedVariationalRequest,
  m: VariationalObjectiveMeasurement,
  seen: Set<string>,
) {
  const raw: unknown = m;
  if (raw === null || typeof raw !== 'object') throw new RangeError('Invalid objective artifact');
  const { artifactId, evidenceOrigin, outcomes } = m;
  if (
    typeof artifactId !== 'string' ||
    !artifactId.trim() ||
    seen.has(artifactId) ||
    evidenceOrigin !== q.evidenceOrigin ||
    !isArray(outcomes) ||
    outcomes.length < 1 ||
    outcomes.length > q.shotsPerEvaluation
  )
    throw new RangeError('Invalid or reused objective artifact');
  const length = outcomes.length;
  let mass = 0,
    total = 0,
    compensation = 0;
  for (let i = 0; i < length; i++) {
    const row = outcomes[i],
      raw: unknown = row;
    if (raw === null || typeof raw !== 'object' || row === undefined)
      throw new RangeError('Invalid objective outcome row');
    const { value, count } = row;
    if (
      !Number.isFinite(value) ||
      value < 0 ||
      value > 1 ||
      !Number.isSafeInteger(count) ||
      count < 0
    )
      throw new RangeError('Invalid normalized objective outcome histogram');
    mass += count;
    const y = value * count - compensation,
      next = total + y;
    compensation = next - total - y;
    total = next;
    if (mass > q.shotsPerEvaluation) throw new RangeError('Objective shot total exceeds request');
  }
  if (outcomes.length !== length)
    throw new RangeError('Objective outcome population changed during admission');
  if (mass !== q.shotsPerEvaluation)
    throw new RangeError('Objective shot count does not match declared budget');
  seen.add(artifactId);
  const mean = total / mass;
  if (mean < -1e-12 || mean > 1 + 1e-12)
    throw new RangeError('Normalized objective mean outside [0,1]');
  return { artifactId, mean: clamp(mean, 0, 1) };
}
/** Adam-SPSA inspired by Wintersperger et al., arXiv:2612.27536v1
 * §V-B: two simultaneous perturbation objective calls per step, combined
 * with Adam bias-corrected moments. The comparison modes use the same call
 * and shot budgets. Bounds are respected by symmetric probes about a
 * projected interior center; the final iterate, not the best noisy probe,
 * is evaluated independently on reserved held-out shots.
 */
export async function optimizeBudgetedVariational(
  request: BudgetedVariationalRequest,
  evaluate: VariationalObjectiveEvaluator,
): Promise<BudgetedVariationalReport> {
  const fields = { ...request };
  if (
    !isArray(fields.initial) ||
    !isArray(fields.bounds) ||
    fields.initial.length > 256 ||
    fields.bounds.length > 256
  )
    throw new RangeError('Invalid bounded variational dimensions');
  const q: BudgetedVariationalRequest = {
    ...fields,
    initial: Array.from(fields.initial),
    bounds: Array.from(fields.bounds, (b) => ({ min: b.min, max: b.max })),
  };
  const p = prepare(q),
    perturb = mulberry32((q.seed ^ 0x62f17c9a) >>> 0);
  const initial = Array.from(q.initial),
    seen = new Set<string>(),
    records: VariationalEvaluationRecord[] = [],
    m = new Float64Array(p.d),
    v = new Float64Array(p.d);
  let x = initial.slice(),
    attempted = 0,
    iterations = 0,
    validationOrdinal = 0,
    status: BudgetedVariationalReport['status'] = 'complete',
    reason: string | null = null;
  async function run(
    parameters: readonly number[],
    phase: VariationalObjectiveCall['phase'],
  ): Promise<number> {
    if (q.signal?.aborted) throw new Error('Optimization aborted');
    if (attempted >= p.maxCalls) throw new Error('Evaluation budget invariant exceeded');
    // An odd multiplier gives distinct 32-bit seeds for all bounded ordinal values.
    // Validation ordinals inhabit a disjoint fixed domain, shared across methods.
    const ordinal = phase === 'gradient' ? attempted : 0x10000000 + validationOrdinal++;
    const seed = (q.seed + Math.imul(ordinal, 0x9e3779b1)) >>> 0;
    // Charge all attempted calls (even a callback failure whose physical
    // shot consumption cannot be independently known).
    const call: VariationalObjectiveCall = {
      parameters: parameters.slice(),
      requestedShots: q.shotsPerEvaluation,
      seed,
      sequence: ++attempted,
      phase,
    };
    const response = await evaluate({ ...call, parameters: call.parameters.slice() });
    const { artifactId, mean } = measurementMean(q, response, seen);
    records.push({ ...call, artifactId, mean });
    return mean;
  }
  let validation: VariationalHeldOutEvidence | null = null;
  try {
    while (attempted + p.gradientCost <= p.maxCalls - p.validationCalls) {
      if (q.signal?.aborted) throw new Error('Optimization aborted');
      const t = iterations + 1,
        c = p.initialProbe / t ** p.probeDecay,
        a = q.learningRate / t ** p.learningDecay;
      if (c <= 0 || !Number.isFinite(c) || a <= 0 || !Number.isFinite(a))
        throw new RangeError('Invalid decayed optimizer step');
      const center = x.map((value, i) => clamp(value, q.bounds[i]!.min + c, q.bounds[i]!.max - c));
      const gradient = new Array<number>(p.d).fill(0);
      if (q.method === 'adam-finite-difference') {
        for (let i = 0; i < p.d; i++) {
          const plus = center.slice(),
            minus = center.slice();
          plus[i] = clamp(center[i]! + c, q.bounds[i]!.min, q.bounds[i]!.max);
          minus[i] = clamp(center[i]! - c, q.bounds[i]!.min, q.bounds[i]!.max);
          const span = plus[i]! - minus[i]!;
          if (span === 0) throw new RangeError('Unrepresentable finite-difference probe');
          const high = await run(plus, 'gradient'),
            low = await run(minus, 'gradient');
          gradient[i] = (high - low) / span;
        }
      } else {
        const signs = center.map(() => (perturb() < 0.5 ? -1 : 1)),
          plus = center.map((x, i) => clamp(x + c * signs[i]!, q.bounds[i]!.min, q.bounds[i]!.max)),
          minus = center.map((x, i) =>
            clamp(x - c * signs[i]!, q.bounds[i]!.min, q.bounds[i]!.max),
          );
        if (plus.some((value, i) => value === minus[i]))
          throw new RangeError('Unrepresentable simultaneous perturbation');
        const high = await run(plus, 'gradient'),
          low = await run(minus, 'gradient');
        for (let i = 0; i < p.d; i++) gradient[i] = (high - low) / (plus[i]! - minus[i]!);
      }
      if (q.signal?.aborted) throw new Error('Optimization aborted');
      const next = center.map((value, i) => {
        const g = gradient[i]!;
        let update = g;
        if (q.method !== 'spsa') {
          m[i] = p.beta1 * m[i]! + (1 - p.beta1) * g;
          v[i] = p.beta2 * v[i]! + (1 - p.beta2) * g * g;
          if (!Number.isFinite(m[i]) || !Number.isFinite(v[i]))
            throw new RangeError('Nonfinite variational moment');
          update = m[i] / (1 - p.beta1 ** t) / (Math.sqrt(v[i] / (1 - p.beta2 ** t)) + p.epsilon);
        }
        if (!Number.isFinite(g) || !Number.isFinite(update) || !Number.isFinite(a * update))
          throw new RangeError('Nonfinite variational optimizer update');
        return clamp(value - a * update, q.bounds[i]!.min, q.bounds[i]!.max);
      });
      x = next;
      iterations++;
    }
    let first = 0,
      last = 0;
    for (let i = 0; i < q.validationPairs; i++) {
      first += await run(initial, 'validate-initial');
      last += await run(x, 'validate-final');
    }
    if (q.signal?.aborted) throw new Error('Optimization aborted');
    const initialMean = first / q.validationPairs,
      finalMean = last / q.validationPairs,
      shotsPerArm = q.validationPairs * q.shotsPerEvaluation;
    // Conditional on training, the held-out fixed-parameter arms use fresh
    // shots. Simultaneous Hoeffding intervals by union bound; iid bounded
    // samples within each arm are an explicit experimental assumption.
    const radius = Math.sqrt((Math.log(4) - Math.log(p.alpha)) / (2 * shotsPerArm));
    const interval: [number, number] = [
      Math.max(0, initialMean - radius) - Math.min(1, finalMean + radius),
      Math.min(1, initialMean + radius) - Math.max(0, finalMean - radius),
    ];
    validation = {
      initialMean,
      finalMean,
      improvement: initialMean - finalMean,
      improvementInterval: interval,
      shotsPerArm,
      confidence: 1 - p.alpha,
      conclusion:
        interval[0] > 0
          ? 'lower-final-loss'
          : interval[1] < 0
            ? 'higher-final-loss'
            : 'inconclusive',
    };
  } catch (e) {
    status = q.signal?.aborted ? 'aborted' : 'evaluation-failed';
    reason = e instanceof Error ? e.message : 'Unknown evaluator failure';
  }
  return {
    method: q.method,
    status,
    reason,
    iterations,
    gradientCallsPerIteration: p.gradientCost,
    attemptedEvaluations: attempted,
    chargedShots: attempted * q.shotsPerEvaluation,
    actualEvaluations: records.length,
    unusedEvaluations: q.maxEvaluations - attempted,
    unusedShots: q.maxShots - attempted * q.shotsPerEvaluation,
    initialParameters: initial,
    finalParameters: x,
    effectiveInitialProbeRadius: p.initialProbe,
    validation,
    records,
    quantumAdvantageClaimAllowed: false,
  };
}
