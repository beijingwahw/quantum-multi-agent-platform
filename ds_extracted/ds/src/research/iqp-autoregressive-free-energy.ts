import { optimizeIqpOrthogonalGibbs } from './iqp-orthogonal-gibbs.js';
import { mulberry32 } from '../utils/rng.js';
import { evaluateIqpProductEnergy, type IqpProductEnergyRequest } from './iqp-product-energy.js';

/** Finite sampled free-energy estimate for the orthogonal IQP+1q
 * autoregressive ensemble in arXiv:2612.40139v1 Eq. 28–29. The probability
 * network is fully visible triangular logistic; entropy uses log p exactly
 * in the mathematical model, not output measurement entropy. */
export interface IqpAutoregressiveModel {
  readonly biases: readonly number[];
  readonly lowerWeights: ReadonlyArray<readonly number[]>;
}
const isArray = (v: unknown): boolean => Array.isArray(v);
const sigmoid = (a: number) => (a >= 0 ? 1 / (1 + Math.exp(-a)) : Math.exp(a) / (1 + Math.exp(a)));
const softplus = (x: number) => Math.max(0, x) + Math.log1p(Math.exp(-Math.abs(x)));
function validate(model: IqpAutoregressiveModel, n: number) {
  const { biases, lowerWeights } = model;
  if (
    !isArray(biases) ||
    biases.length !== n ||
    !Array.from(biases).every(Number.isFinite) ||
    !isArray(lowerWeights) ||
    lowerWeights.length !== n
  )
    throw new RangeError('Invalid triangular belief network');
  return Array.from(lowerWeights, (row, i) => {
    if (!isArray(row) || row.length !== i || !Array.from(row).every(Number.isFinite))
      throw new RangeError('Invalid lower-triangular belief weights');
    const absoluteBound = Math.abs(biases[i]!) + row.reduce((sum, v) => sum + Math.abs(v), 0);
    if (!Number.isFinite(absoluteBound) || absoluteBound > 64)
      throw new RangeError('Belief logit outside bounded reference domain');
    return absoluteBound;
  });
}
function logit(model: IqpAutoregressiveModel, bits: readonly number[], i: number) {
  return model.lowerWeights[i]!.reduce((s, w, j) => s + w * bits[j]!, model.biases[i]!);
}
export function iqpAutoregressiveLogProbability(model: IqpAutoregressiveModel, basisBits: string) {
  if (typeof basisBits !== 'string') throw new RangeError('Invalid autoregressive basis bits');
  const n = basisBits.length;
  if (n < 1 || n > 256 || /[^01]/.test(basisBits))
    throw new RangeError('Invalid autoregressive basis bits');
  validate(model, n);
  const bits = [...basisBits].map(Number);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const a = logit(model, bits, i);
    lp -= softplus(bits[i] === 1 ? -a : a);
  }
  return lp;
}
export interface IqpAutoregressiveFreeEnergyRequest {
  readonly circuit: Omit<IqpProductEnergyRequest, 'basisBits' | 'maxTerms' | 'maxOperations'>;
  readonly network: IqpAutoregressiveModel;
  readonly beta: number;
  readonly seed: number;
  readonly shots: number;
  readonly failureProbability: number;
  readonly maxTermsPerShot: number;
  readonly maxOperationsPerShot: number;
  readonly maxTotalOperations: number;
}
export function estimateIqpAutoregressiveFreeEnergy(r: IqpAutoregressiveFreeEnergyRequest) {
  const {
      circuit,
      network,
      beta,
      seed,
      shots,
      failureProbability,
      maxTermsPerShot,
      maxOperationsPerShot,
      maxTotalOperations,
    } = r,
    n = circuit.qubits;
  if (
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 256 ||
    !Number.isFinite(beta) ||
    beta <= 0 ||
    !Number.isSafeInteger(seed) ||
    seed < 0 ||
    seed > 0xffffffff ||
    !Number.isSafeInteger(shots) ||
    shots < 1 ||
    shots > 4096 ||
    !Number.isFinite(failureProbability) ||
    failureProbability <= 0 ||
    failureProbability >= 1 ||
    !Number.isSafeInteger(maxTermsPerShot) ||
    maxTermsPerShot < 1 ||
    maxTermsPerShot > 262144 ||
    !Number.isSafeInteger(maxOperationsPerShot) ||
    maxOperationsPerShot < 1 ||
    maxOperationsPerShot > 5_000_000 ||
    !Number.isSafeInteger(maxTotalOperations) ||
    maxTotalOperations < 1 ||
    maxTotalOperations > 50_000_000
  )
    throw new RangeError('Invalid bounded IQP ensemble sampling request');
  const bounds = validate(network, n),
    logBound = bounds.reduce((s, b) => s + softplus(b), 0);
  const Ebound =
    circuit.zz.reduce((s, e) => s + Math.abs(e.coefficient), 0) +
    circuit.xCoefficients.reduce((s, e) => s + Math.abs(e), 0);
  const width = 2 * Ebound + logBound / beta;
  if (!Number.isFinite(width)) throw new RangeError('Invalid IQP energy/log-probability range');
  const rng = mulberry32(seed),
    networkWork = (n * (n + 1)) / 2;
  let energy = 0,
    entropy = 0,
    free = 0,
    operations = 0,
    completedShots = 0,
    peakTerms = 0;
  const incomplete = () => ({
    status: 'budget-exceeded' as const,
    requestedShots: shots,
    completedShots,
    operations,
    peakTerms,
    energyEstimate: null,
    entropyEstimate: null,
    freeEnergyEstimate: null,
    conditionalHoeffding: null,
  });
  for (let shot = 0; shot < shots; shot++) {
    if (maxTotalOperations - operations <= networkWork) return incomplete();
    const bits: number[] = [];
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const a = logit(network, bits, i),
        p = sigmoid(a),
        b = rng() < p ? 1 : 0;
      bits.push(b);
      lp -= softplus(b === 1 ? -a : a);
    }
    operations += networkWork;
    const observation = evaluateIqpProductEnergy({
      ...circuit,
      basisBits: bits.join(''),
      maxTerms: maxTermsPerShot,
      maxOperations: Math.min(maxOperationsPerShot, maxTotalOperations - operations),
    });
    operations += observation.operations;
    peakTerms = Math.max(peakTerms, observation.peakTerms);
    if (observation.status === 'budget-exceeded') return incomplete();
    if (
      Math.abs(observation.energy) > Ebound + 1e-10 * Math.max(1, Ebound) ||
      -lp > logBound + 1e-10 * Math.max(1, logBound)
    )
      throw new Error('Sample violates declared free-energy observation envelope');
    energy += observation.energy;
    entropy -= lp;
    free += observation.energy + lp / beta;
    completedShots++;
  }
  const mean = free / shots,
    radius =
      (width + 1e-10 * Math.max(1, width)) *
      Math.sqrt((Math.log(2) - Math.log(failureProbability)) / (2 * shots));
  if (![mean, energy, entropy, radius, mean - radius, mean + radius].every(Number.isFinite))
    throw new RangeError('Sampled free-energy arithmetic overflow');
  return {
    status: 'complete' as const,
    requestedShots: shots,
    completedShots,
    operations,
    peakTerms,
    energyEstimate: energy / shots,
    entropyEstimate: entropy / shots,
    freeEnergyEstimate: mean,
    conditionalHoeffding: {
      lower: mean - radius,
      upper: mean + radius,
      radius,
      failureProbability,
      declaredObservationRangeWidth: width,
      assumption: 'ideal-independent-Bernoulli-draws-and-declared-energy-range',
    },
    evidenceScope: 'seeded-classical-IQP-ensemble-estimate' as const,
  };
}

/** Finite exact-enumeration (up to floating arithmetic) gradient reference for
 * a frozen IQP basis, not a scalable training or convergence theorem. */
export interface IqpAutoregressiveFitRequest {
  readonly circuit: IqpAutoregressiveFreeEnergyRequest['circuit'];
  readonly network: IqpAutoregressiveModel;
  readonly beta: number;
  readonly maxEvaluations: number;
  readonly initialStep: number;
}
export function fitIqpAutoregressiveReference(r: IqpAutoregressiveFitRequest) {
  const { circuit, network, beta, maxEvaluations, initialStep } = r,
    n = circuit.qubits;
  if (
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 8 ||
    !Number.isFinite(beta) ||
    beta <= 0 ||
    !Number.isSafeInteger(maxEvaluations) ||
    maxEvaluations < 1 ||
    maxEvaluations > 1024 ||
    !Number.isFinite(initialStep) ||
    initialStep <= 0 ||
    initialStep > 64
  )
    throw new RangeError('Invalid bounded autoregressive fit');
  validate(network, n);
  const reference = optimizeIqpOrthogonalGibbs({ ...circuit, beta });
  const energies = reference.basisEnergies;
  const D = 1 << n,
    words = Array.from({ length: D }, (_, w) => Array.from({ length: n }, (_, q) => (w >> q) & 1));
  const flatten = (m: IqpAutoregressiveModel) =>
    m.biases.flatMap((b, q) => [b, ...m.lowerWeights[q]!]);
  const fromFlat = (params: readonly number[]) => {
    const biases: number[] = [],
      lowerWeights: number[][] = [];
    let i = 0;
    for (let q = 0; q < n; q++) {
      biases.push(params[i++]!);
      lowerWeights.push(params.slice(i, i + q));
      i += q;
    }
    return { biases, lowerWeights };
  };
  let evaluations = 0;
  function evaluate(model: IqpAutoregressiveModel) {
    evaluations++;
    let free = 0,
      probability = 0;
    const gradient = Array.from({ length: (n * (n + 1)) / 2 }, () => 0),
      meanScore = gradient.slice();
    for (let w = 0; w < D; w++) {
      const bits = words[w]!,
        score: number[] = [];
      let lp = 0;
      for (let q = 0; q < n; q++) {
        const a = logit(model, bits, q),
          b = bits[q]!,
          s = b === 1 ? sigmoid(-a) : -sigmoid(a);
        lp -= softplus(b === 1 ? -a : a);
        score.push(s);
        for (let j = 0; j < q; j++) score.push(s * bits[j]!);
      }
      const p = Math.exp(lp),
        f = energies[w]! + lp / beta;
      probability += p;
      free += p * f;
      for (let j = 0; j < score.length; j++) {
        gradient[j]! += p * f * score[j]!;
        meanScore[j]! += p * score[j]!;
      }
    }
    // Score-centering removes the additive entropy derivative constant
    // and reduces cancellation against a large energy offset.
    for (let j = 0; j < gradient.length; j++) gradient[j]! -= free * meanScore[j]!;
    if (Math.abs(probability - 1) > 1e-11 || ![free, ...gradient].every(Number.isFinite))
      throw new RangeError('Invalid enumerated free-energy gradient');
    return { freeEnergy: free, gradient };
  }
  let p = flatten(network),
    current = evaluate(network),
    step = initialStep;
  const initial = { ...current, gradient: current.gradient.slice() },
    history = [current.freeEnergy];
  let rejectedSteps = 0;
  while (evaluations < maxEvaluations) {
    if (current.gradient.every((g) => Math.abs(g) <= 1e-10)) break;
    const next = p.map((v, i) => v - step * current.gradient[i]!);
    if (next.every((v, i) => v === p[i])) break;
    const candidate = fromFlat(next);
    try {
      validate(candidate, n);
    } catch {
      rejectedSteps++;
      step /= 2;
      if (step < 1e-12) break;
      continue;
    }
    const trial = evaluate(candidate);
    if (trial.freeEnergy < current.freeEnergy) {
      p = next;
      current = trial;
      history.push(current.freeEnergy);
      step = Math.min(initialStep, step * 2);
    } else {
      rejectedSteps++;
      step /= 2;
      if (step < 1e-12) break;
    }
  }
  return {
    model: fromFlat(p),
    initialFreeEnergy: initial.freeEnergy,
    initialGradient: initial.gradient,
    freeEnergy: current.freeEnergy,
    gradient: current.gradient,
    acceptedHistory: history,
    evaluations,
    rejectedSteps,
    unconstrainedFixedBasisFreeEnergy: reference.optimalFreeEnergy,
    scope: 'enumerated-frozen-basis-reference' as const,
  };
}
