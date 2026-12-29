/** Fixed-angle exact-objective tensor-product reference on proven additive hard factors. */
import { GAMMA_BOUND, BETA_BOUND } from '../core/constants.js';
import {
  couplingKey,
  decodeCouplingKey,
  isValidAssignment,
  type AssignmentProblem,
} from '../core/quantum-optimizer.js';
import {
  buildSubspaceModelOwned,
  exactSubspaceCostWorkBound,
  SubspaceState,
  type SubspaceModel,
} from '../core/subspace-optimizer.js';
import {
  assertUnitStateProbabilityMass,
  prepareProbabilitySampler,
  optimizeAnglesByCoordinateDescent,
} from '../core/solver-common.js';
import {
  snapshotAssignmentProblem,
  exactPartialAssignmentWelfare,
} from '../core/qpu/exact-assignment-welfare.js';
import { exactBinary64Units, roundExactBinary64Units } from '../utils/exact-binary64.js';
import {
  DEFAULT_RECTANGULAR_SWAP_WORK,
  rectangularSwapWorkBound,
} from '../core/rectangular-swap-fibers.js';
import {
  certifyIndependentHitBudget,
  type ProbabilityFractionInput,
} from './independent-hit-probability-budget.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
import { evaluateFactorizedEnergyCvar } from './factorized-energy-cvar.js';
import { mulberry32 } from '../utils/rng.js';
import { solveFactorizedHardAssignment } from './hard-assignment-factorization.js';

export interface FactorizedQaoaReferenceRequest {
  readonly problem: AssignmentProblem;
  readonly gammas: readonly number[];
  readonly betas: readonly number[];
  readonly mixer: 'adjacency' | 'laplacian';
  readonly mixerTopology?: 'legacy' | 'move-and-swap';
  readonly maxRectangularSwapWork?: number;
  /** Aggregate exact model cost work across all factors, not a per-factor multiplier. */
  readonly maxExactFactorCostWork?: number;
  /** Aggregate reserved Int32 fiber backing entries (order + runs). */
  readonly maxFiberEntries?: number;
  readonly shots: number;
  readonly seed: number;
  readonly maxFactorDimension: number;
  readonly maxTotalFactorStates: number;
  readonly maxProofNodes: number;
  readonly maxProofWork: number;
  readonly maxWork: number;
  /** Explicit bounded global lower-tail convolution; never a sum of local tails. */
  readonly cvar?: {
    readonly alpha: number;
    readonly maxBins: number;
    readonly maxRationalBits: number;
    readonly maxConvolutionWorkPerEvaluation: number;
  };
  /** Optimize the inclusive global welfare target probability, not a
   * threshold phase separator and not independent local target events. */
  readonly targetProbability?: {
    readonly welfareThreshold: number;
    readonly maxIdealMissProbability?: ProbabilityFractionInput;
    readonly maxBins: number;
    readonly maxRationalBits: number;
    readonly maxConvolutionWorkPerEvaluation: number;
  };
  /** Optional common-angle mean-energy optimization; never optimize individual
   * factors at different cost scales or reinterpret CVaR as additive. */
  readonly optimization?: {
    readonly maxEvaluations: number;
    readonly restarts: number;
  };
}
const valid = (n: number, a: number, b: number) => Number.isSafeInteger(n) && n >= a && n <= b;

/** Global uniform feasible state factors; the exact centered global cost
 * is a sum of factor energies divided by the SAME total spectral span.
 * No local angle renormalization. This is a fixed-angle mean/shot reference,
 * not an optimizer, CVaR factorization, device run, or bitwise floating claim. */
export function evaluateFactorizedQaoaReference(input: FactorizedQaoaReferenceRequest) {
  const r = structuredClone(input),
    p = snapshotAssignmentProblem(r.problem),
    m = p.taskIds.length,
    n = p.agentIds.length;
  const mixer: unknown = r.mixer,
    topology: unknown = r.mixerTopology;
  if (
    !valid(r.gammas.length, 1, 64) ||
    r.betas.length !== r.gammas.length ||
    r.gammas.some((x) => !Number.isFinite(x) || Math.abs(x) > GAMMA_BOUND) ||
    r.betas.some((x) => !Number.isFinite(x) || Math.abs(x) > BETA_BOUND) ||
    (mixer !== 'adjacency' && mixer !== 'laplacian') ||
    (topology !== undefined && topology !== 'legacy' && topology !== 'move-and-swap') ||
    !valid(r.shots, 1, 4096) ||
    !valid(r.seed, 0, 0xffffffff) ||
    !valid(r.maxFactorDimension, 1, 65536) ||
    !valid(r.maxTotalFactorStates, 1, 65536) ||
    !valid(r.maxWork, 1, 5_000_000) ||
    !valid(r.maxExactFactorCostWork ?? 2_000_000, 1, 20_000_000) ||
    !valid(r.maxRectangularSwapWork ?? DEFAULT_RECTANGULAR_SWAP_WORK, 1, 20_000_000) ||
    !valid(r.maxFiberEntries ?? 2_000_000, 1, 20_000_000) ||
    (r.cvar !== undefined && r.targetProbability !== undefined) ||
    (r.targetProbability !== undefined &&
      (!Number.isFinite(r.targetProbability.welfareThreshold) ||
        !valid(r.targetProbability.maxBins, 1, 65536) ||
        !valid(r.targetProbability.maxRationalBits, 1, 65536) ||
        !valid(r.targetProbability.maxConvolutionWorkPerEvaluation, 1, 2_000_000))) ||
    (r.cvar !== undefined &&
      (!Number.isFinite(r.cvar.alpha) ||
        r.cvar.alpha <= 0 ||
        r.cvar.alpha >= 1 ||
        !valid(r.cvar.maxBins, 1, 65536) ||
        !valid(r.cvar.maxRationalBits, 1, 65536) ||
        !valid(r.cvar.maxConvolutionWorkPerEvaluation, 1, 2_000_000))) ||
    (r.optimization !== undefined &&
      (!valid(r.optimization.maxEvaluations, 1, 4096) ||
        !valid(r.optimization.restarts, 1, 64) ||
        r.gammas.some((x) => x < 0) ||
        r.betas.some((x) => x < 0)))
  )
    throw new RangeError('Invalid bounded factorized fixed-angle reference');
  if (r.targetProbability?.maxIdealMissProbability !== undefined) {
    const tolerance = r.targetProbability.maxIdealMissProbability;
    parseExactProbabilityFraction(
      tolerance.numerator,
      tolerance.denominator,
      r.targetProbability.maxRationalBits,
    );
  }
  const proof = solveFactorizedHardAssignment(p, {
    maxNodes: r.maxProofNodes,
    maxWork: r.maxProofWork,
  });
  if (
    proof.status !== 'exact-factorized' ||
    proof.optimumUnits === null ||
    proof.feasibleAssignmentCount === null
  )
    throw new RangeError('Complete additive hard factorization proof required');
  const taskIndex = new Map(p.taskIds.map((x, i) => [x, i])),
    agentIndex = new Map(p.agentIds.map((x, i) => [x, i]));
  const taskFactor = new Map<number, number>();
  const blocks = proof.components.map((c, index) => {
    const tasks = c.taskIds.map((x) => taskIndex.get(x)!),
      agents = c.agentIds.map((x) => agentIndex.get(x)!);
    tasks.forEach((t) => taskFactor.set(t, index));
    return {
      tasks,
      agents,
      taskLocal: new Map(tasks.map((t, i) => [t, i])),
      agentLocal: new Map(agents.map((a, i) => [a, i])),
      problem: {
        taskIds: c.taskIds.slice(),
        agentIds: c.agentIds.slice(),
        weights: tasks.map((t) => agents.map((a) => p.weights[t]![a]!)),
        ineligible: tasks.map((t) => agents.map((a) => p.ineligible[t]![a]!)),
        couplings: new Map<number, number>(),
        penaltyOneHot: 0,
        penaltyCapacity: 0,
      },
    };
  });
  for (const [key, value] of p.couplings) {
    const { q1, q2 } = decodeCouplingKey(key, m * n),
      t1 = Math.floor(q1 / n),
      t2 = Math.floor(q2 / n),
      a1 = q1 % n,
      a2 = q2 % n;
    if (value === 0 || t1 === t2 || a1 === a2 || p.ineligible[t1]![a1] || p.ineligible[t2]![a2])
      continue;
    const b1 = taskFactor.get(t1)!,
      b2 = taskFactor.get(t2)!;
    if (b1 !== b2) throw new Error('Factor quantum cost contains a nonzero cross interaction');
    const block = blocks[b1]!,
      localN = block.agents.length;
    block.problem.couplings.set(
      couplingKey(
        block.taskLocal.get(t1)! * localN + block.agentLocal.get(a1)!,
        block.taskLocal.get(t2)! * localN + block.agentLocal.get(a2)!,
        block.tasks.length * localN,
      ),
      value,
    );
  }
  // The independent exact hard-factor proof already gives each component's
  // cardinality. Admit the TOTAL model memory and construction work before
  // building any subspace, rather than granting each component a fresh cap.
  const planned = blocks.map((block, index) => {
    const dimension = proof.components[index]!.feasibleAssignments;
    const lm = block.tasks.length,
      ln = block.agents.length;
    const swaps = (lm * (lm - 1)) / 2;
    const combined = r.mixerTopology === 'move-and-swap';
    const groups = ln > lm ? lm + (combined ? swaps : 0) : swaps;
    const useMixers = combined || m === n || ln > lm;
    if (!valid(dimension, 1, r.maxFactorDimension))
      throw new RangeError('Factor feasible basis exceeds budget');
    return {
      dimension,
      groups,
      useMixers,
      exactCostWork: exactSubspaceCostWorkBound(lm, ln, dimension, block.problem.couplings.size),
      rectangularSwapWork: combined ? rectangularSwapWorkBound(lm, ln, dimension) : 0,
      fiberEntries: 2 * dimension * groups,
      evolutionWork: dimension * (2 + r.gammas.length * (1 + (useMixers ? groups : 0))),
      outputWork: dimension * lm,
    };
  });
  const totals = planned.reduce(
    (a, b) => ({
      states: a.states + b.dimension,
      exactCostWork: a.exactCostWork + b.exactCostWork,
      rectangularSwapWork: a.rectangularSwapWork + b.rectangularSwapWork,
      fiberEntries: a.fiberEntries + b.fiberEntries,
      evolutionWork: a.evolutionWork + b.evolutionWork,
      outputWork: a.outputWork + b.outputWork,
    }),
    {
      states: 0,
      exactCostWork: 0,
      rectangularSwapWork: 0,
      fiberEntries: 0,
      evolutionWork: 0,
      outputWork: 0,
    },
  );
  const buildLimits = {
    exactCostWork: r.maxExactFactorCostWork ?? 2_000_000,
    rectangularSwapWork: r.maxRectangularSwapWork ?? DEFAULT_RECTANGULAR_SWAP_WORK,
    fiberEntries: r.maxFiberEntries ?? 2_000_000,
  };
  if (
    !Object.values(totals).every(Number.isSafeInteger) ||
    totals.states > r.maxTotalFactorStates ||
    totals.exactCostWork > buildLimits.exactCostWork ||
    totals.rectangularSwapWork > buildLimits.rectangularSwapWork ||
    totals.fiberEntries > buildLimits.fiberEntries
  )
    throw new RangeError('Aggregate factor model build or fiber storage budget exceeded');
  const shotWork = r.shots * (m + p.couplings.size + blocks.length * 18);
  const convolutionReserve = (r.cvar ?? r.targetProbability)?.maxConvolutionWorkPerEvaluation ?? 0;
  const reservedEvaluationWork = totals.evolutionWork + convolutionReserve;
  const mandatoryWork = reservedEvaluationWork + totals.outputWork + shotWork;
  if (!Number.isSafeInteger(mandatoryWork) || mandatoryWork > r.maxWork)
    throw new RangeError('Factor evolution or joint-shot work bound exceeded before model build');
  if (r.optimization !== undefined && mandatoryWork + reservedEvaluationWork > r.maxWork)
    throw new RangeError(
      'Insufficient work for one optimization evaluation and final replay before model build',
    );
  let sumDimension = 0,
    globalDimension = 1n,
    span = 0n,
    globalMinimum = 0n;
  const factors: Array<{
    block: (typeof blocks)[number];
    model: SubspaceModel;
    useMixers: boolean;
  }> = [];
  for (const [index, block] of blocks.entries()) {
    const remaining = r.maxTotalFactorStates - sumDimension;
    if (remaining < 1) throw new RangeError('Factor state budget exceeded');
    const model = buildSubspaceModelOwned(block.problem, {
      dimensionCap: Math.min(remaining, r.maxFactorDimension),
      objectivePrecision: 'exact-centered',
      ...(r.maxExactFactorCostWork === undefined
        ? {}
        : { maxExactCostWork: r.maxExactFactorCostWork }),
      mixerHamiltonian: r.mixer,
      mixerTopology: r.mixerTopology ?? 'legacy',
      ...(r.maxRectangularSwapWork === undefined
        ? {}
        : { maxRectangularSwapWork: r.maxRectangularSwapWork }),
    });
    if (model?.exactCenteredCost === undefined)
      throw new RangeError('Factor feasible basis exceeds budget');
    if (
      model.dimension !== planned[index]!.dimension ||
      model.mixers.length !== planned[index]!.groups
    )
      throw new Error('Factor build contradicts preallocation census');
    const cost = model.exactCenteredCost;
    sumDimension += model.dimension;
    globalDimension *= BigInt(model.dimension);
    span += cost.maximumEnergyUnits - cost.minimumEnergyUnits;
    globalMinimum += cost.minimumEnergyUnits;
    // The repository's global mixer convention is move if m<n, swap if
    // m=n. A full local factor has no global legal moves; substituting its
    // local swap mixer here would change the algorithm.
    if (m === n && model.m !== model.n)
      throw new Error('Full assignment factor violates agent conservation');
    const useMixers = r.mixerTopology === 'move-and-swap' || m === n || model.n > model.m;
    factors.push({ block, model, useMixers });
  }
  if (globalDimension !== BigInt(proof.feasibleAssignmentCount))
    throw new Error('Factor state census contradicts exact hard assignment proof');
  const evolutionWork = totals.evolutionWork,
    outputWork = totals.outputWork;
  const prepared = factors.map((f) => {
    const exact = f.model.exactCenteredCost!;
    const energies = Float64Array.from(exact.energyUnits, (e) => {
      if (span === 0n) return 0;
      const normalized = roundExactBinary64Units(
        (e - exact.minimumEnergyUnits) * (1n << 1074n),
        span,
      );
      if (normalized === null) throw new Error('Factor normalized phase overflow');
      return normalized;
    });
    return { factor: f, energies, state: new SubspaceState(f.model.dimension) };
  });
  function simulate(gammas: readonly number[], betas: readonly number[]) {
    return prepared.map(({ factor: f, energies, state }) => {
      state.setUniform();
      for (let k = 0; k < gammas.length; k++) {
        state.applyCostPhase(gammas[k]!, energies);
        if (f.useMixers)
          for (const group of f.model.mixers) {
            if (r.mixer === 'laplacian') state.applyFiberLaplacian(group, betas[k]!);
            else state.applyFiberMixer(group, betas[k]!);
          }
      }
      const probs = state.probabilities(),
        sampler = prepareProbabilitySampler(probs);
      assertUnitStateProbabilityMass(sampler.mass);
      let welfareMean = 0,
        normalizedMean = 0;
      for (let s = 0; s < probs.length; s++) {
        const probability = probs[s]! / sampler.mass;
        welfareMean += -f.model.energies[s]! * probability;
        normalizedMean += energies[s]! * probability;
      }
      return { factor: f, probs, sampler, welfareMean, normalizedMean };
    });
  }
  const meanNormalized = (states: ReturnType<typeof simulate>) =>
    states.reduce((a, b) => a + b.normalizedMean, 0);
  const exactAlpha = (() => {
    if (r.cvar === undefined) return null;
    let numerator = exactBinary64Units(r.cvar.alpha),
      denominator = 1n << 1074n;
    while ((numerator & 1n) === 0n && denominator > 1n) {
      numerator >>= 1n;
      denominator >>= 1n;
    }
    return { numerator: numerator.toString(), denominator: denominator.toString() };
  })();
  const targetUnits =
    r.targetProbability === undefined
      ? null
      : exactBinary64Units(r.targetProbability.welfareThreshold);
  let convolutionWork = 0;
  function objective(states: ReturnType<typeof simulate>) {
    const risk = r.cvar ?? r.targetProbability;
    if (risk === undefined) return { value: meanNormalized(states), tail: null };

    const tail = evaluateFactorizedEnergyCvar({
      factors: states.map((f, i) => ({
        id: 'factor-' + i,
        energyUnits: f.factor.model.exactCenteredCost!.energyUnits.map(String),
        rawBornWeights: Array.from(f.probs),
      })),
      alpha: exactAlpha ?? { numerator: 1, denominator: 1 },
      ...(targetUnits === null ? {} : { atMostEnergyUnits: (-targetUnits).toString() }),
      independence: 'declared-product-of-factor-distributions',
      maxBins: risk.maxBins,
      maxRationalBits: risk.maxRationalBits,
      maxWork: risk.maxConvolutionWorkPerEvaluation,
    });
    convolutionWork += tail.work;
    if (targetUnits !== null) {
      const p = tail.atMostEnergyProbability;
      if (p === undefined) throw new Error('Missing exact global target probability');
      const den = BigInt(p.denominator),
        num = BigInt(p.numerator);
      const value = roundExactBinary64Units((den - num) * (1n << 1074n), den);
      if (value === null || !Number.isFinite(value) || value < 0 || value > 1)
        throw new Error('Invalid normalized global target objective');
      return { value, tail };
    }
    const denominator = BigInt(tail.lowerTailCvar.denominator),
      numerator = BigInt(tail.lowerTailCvar.numerator);
    const value =
      span === 0n
        ? 0
        : roundExactBinary64Units(
            (numerator - globalMinimum * denominator) * (1n << 1074n),
            denominator * span,
          );
    if (value === null || !Number.isFinite(value) || value < 0 || value > 1)
      throw new Error('Invalid normalized global CVaR objective');
    return { value, tail };
  }

  let gammas = [...r.gammas],
    betas = [...r.betas],
    optimizationEvidence: {
      requestedEvaluationLimit: number;
      effectiveEvaluationLimit: number;
      evaluations: number;
      initialObjectiveNormalized: number;
      finalObjectiveNormalized: number;
      initialExpectationNormalized?: number;
      finalExpectationNormalized?: number;
      budgetExhausted: boolean;
      commonAnglesOnly: true;
    } | null = null;
  if (r.optimization !== undefined) {
    // A separate final replay and all raw joint shots are reserved before
    // optimization. No objective call may exceed the declared work envelope.
    const effective = Math.min(
      r.optimization.maxEvaluations,
      Math.floor((r.maxWork - mandatoryWork) / reservedEvaluationWork),
    );
    if (effective < 1)
      throw new RangeError('Insufficient work for one optimization evaluation and final replay');
    let first: number | null = null;
    const layers = gammas.length;
    const optimized = optimizeAnglesByCoordinateDescent(
      (a) => {
        const e = objective(simulate(a.slice(0, layers), a.slice(layers))).value;
        if (!Number.isFinite(e)) throw new Error('Nonfinite factor normalized expectation');
        first ??= e;
        return e;
      },
      layers,
      r.optimization.restarts,
      mulberry32(r.seed),
      {
        maxEvaluations: effective,
        initialLayerAngles: [...gammas, ...betas],
        warmStart: true,
      },
    );
    const initial = (): number | null => first;
    const start = initial();
    if (
      start === null ||
      optimized.evaluations < 1 ||
      optimized.evaluations > effective ||
      optimized.expectation > start
    )
      throw new Error('Invalid factor common-angle optimization evidence');
    gammas = optimized.angles.slice(0, layers);
    betas = optimized.angles.slice(layers);
    optimizationEvidence = {
      requestedEvaluationLimit: r.optimization.maxEvaluations,
      effectiveEvaluationLimit: effective,
      evaluations: optimized.evaluations,
      initialObjectiveNormalized: start,
      finalObjectiveNormalized: optimized.expectation,
      ...(r.cvar === undefined && r.targetProbability === undefined
        ? { initialExpectationNormalized: start, finalExpectationNormalized: optimized.expectation }
        : {}),
      budgetExhausted: optimized.evaluations === effective,
      commonAnglesOnly: true,
    };
  }
  const states = simulate(gammas, betas),
    finalExpectation = meanNormalized(states),
    finalObjective = objective(states);
  if (
    optimizationEvidence !== null &&
    finalObjective.value !== optimizationEvidence.finalObjectiveNormalized
  )
    throw new Error('Final factor objective replay differs from the admitted optimum');
  const work =
    evolutionWork * (1 + (optimizationEvidence?.evaluations ?? 0)) +
    outputWork +
    shotWork +
    convolutionWork;
  if (work > r.maxWork) throw new Error('Factor objective exceeded reserved work');
  const rng = mulberry32(r.seed);
  let best: bigint | null = null,
    bestAssignment: number[] | null = null,
    bestIndices: number[] | null = null,
    bestCount = 0,
    observedTargetHits = 0;
  for (let shot = 0; shot < r.shots; shot++) {
    const assignment = Array<number>(m).fill(-1),
      indices: number[] = [];
    for (const f of states) {
      const k = f.sampler.sample(rng);
      indices.push(k);
      for (let t = 0; t < f.factor.model.m; t++)
        assignment[f.factor.block.tasks[t]!] =
          f.factor.block.agents[f.factor.model.assignmentAt[k * f.factor.model.m + t]!]!;
    }
    if (!isValidAssignment(p, assignment))
      throw new Error('Joint sampled factors violate original hard assignment');
    const value = exactPartialAssignmentWelfare(p, assignment);
    if (targetUnits !== null && value >= targetUnits) observedTargetHits++;
    if (best === null || value > best) {
      best = value;
      bestAssignment = assignment;
      bestIndices = indices;
      bestCount = 1;
    } else if (bestAssignment !== null && assignment.every((a, i) => a === bestAssignment![i]))
      bestCount++;
  }
  const final = (): {
    welfare: bigint | null;
    assignment: number[] | null;
    indices: number[] | null;
  } => ({ welfare: best, assignment: bestAssignment, indices: bestIndices });
  const selected = final();
  if (
    selected.welfare === null ||
    selected.assignment === null ||
    selected.indices === null ||
    selected.welfare > BigInt(proof.optimumUnits)
  )
    throw new Error('Invalid exact factor joint shot evidence');
  if (targetUnits !== null && observedTargetHits > 0 !== selected.welfare >= targetUnits)
    throw new Error('Joint target readout contradicts best observed assignment');
  let logProbability = 0;
  for (let i = 0; i < states.length; i++) {
    const f = states[i]!;
    logProbability += Math.log(f.probs[selected.indices[i]!]!) - Math.log(f.sampler.mass);
  }
  const meanWelfare = states.reduce((a, f) => a + f.welfareMean, 0);
  const globalMoveOrSwap: 'move' | 'swap' | 'move-and-swap' =
    m < n ? (r.mixerTopology === 'move-and-swap' ? 'move-and-swap' : 'move') : 'swap';
  return {
    modelDigest: proof.modelDigest,
    proof,
    work,
    buildEvidence: {
      exactCostWork: totals.exactCostWork,
      rectangularSwapWork: totals.rectangularSwapWork,
      reservedFiberEntries: totals.fiberEntries,
      limits: buildLimits,
      independentCardinalityPreflight: true as const,
    },
    globalFeasibleDimension: globalDimension.toString(),
    sumFactorDimensions: sumDimension,
    globalCenteredEnergySpanUnits: span.toString(),
    globalMoveOrSwap,
    factors: states.map((f) => ({
      taskIds: f.factor.model.problem.taskIds,
      agentIds: f.factor.model.problem.agentIds,
      applyLocalMixers: f.factor.useMixers,
      dimension: f.factor.model.dimension,
      localWelfareMean: f.welfareMean,
      assignmentAt: Array.from(f.factor.model.assignmentAt),
      probabilities: Array.from(f.probs, (v) => v / f.sampler.mass),
      observedNormSquared: f.sampler.mass,
    })),
    meanWelfare: Number.isFinite(meanWelfare) ? meanWelfare : null,
    normalizedMeanEnergy: finalExpectation,
    objectiveKind:
      r.targetProbability !== undefined
        ? ('global-target-probability' as const)
        : r.cvar === undefined
          ? ('mean' as const)
          : ('global-lower-tail-cvar' as const),
    normalizedObjectiveEnergy: finalObjective.value,
    ...(finalObjective.tail === null || targetUnits !== null
      ? {}
      : { cvarEvidence: finalObjective.tail, cvarConvolutionWork: convolutionWork }),
    ...(targetUnits === null
      ? {}
      : (() => {
          const probability = finalObjective.tail?.atMostEnergyProbability;
          if (probability === undefined) throw new Error('Missing final target evidence');
          const numerator = BigInt(probability.numerator),
            denominator = BigInt(probability.denominator);
          return {
            targetEvidence: {
              welfareThresholdUnits: targetUnits.toString(),
              idealSingleReadProbability: probability,
              idealNoHitProbability: {
                baseNumerator: (denominator - numerator).toString(),
                baseDenominator: probability.denominator,
                exponent: r.shots,
              },
              ...(r.targetProbability?.maxIdealMissProbability === undefined
                ? {}
                : {
                    idealMissCertificate: certifyIndependentHitBudget({
                      singleHitProbability: probability,
                      maxMissProbability: r.targetProbability.maxIdealMissProbability,
                      maxShots: r.shots,
                      precisionBits: 256,
                      maxRationalBits: r.targetProbability.maxRationalBits,
                    }),
                  }),
              observedTargetHits,
              observedTargetFrequency: observedTargetHits / r.shots,
              convolutionWork,
            },
          };
        })()),

    angles: { gammas, betas },
    ...(optimizationEvidence === null ? {} : { optimizationEvidence }),
    selectedAssignment: selected.assignment,
    selectedWelfareUnits: selected.welfare.toString(),
    exactGapUnits: (BigInt(proof.optimumUnits) - selected.welfare).toString(),
    observedJointReads: r.shots,
    observedSelectedOccurrences: bestCount,
    observedSelectedFrequency: bestCount / r.shots,
    analyticSelectedLogProbability: logProbability,
    idealFactorizedFixedAngleOnly: optimizationEvidence === null,
    idealFactorizedMeanObjectiveOnly: r.cvar === undefined && r.targetProbability === undefined,
    compatibleGlobalMixerRespected: true as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
