import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateFactorizedQaoaReference as factor,
  type FactorizedQaoaReferenceRequest,
} from '../src/research/factorized-qaoa-reference.js';
import { buildSubspaceModel, SubspaceState } from '../src/core/subspace-optimizer.js';
import { exactPartialAssignmentWelfare } from '../src/core/qpu/exact-assignment-welfare.js';
import {
  couplingKey,
  type AssignmentProblem,
  isValidAssignment,
} from '../src/core/quantum-optimizer.js';
import { mulberry32 } from '../src/utils/rng.js';

const options = {
  gammas: [0.4, 0.7],
  betas: [0.8, 0.3],
  mixer: 'adjacency' as const,
  shots: 64,
  seed: 92,
  maxFactorDimension: 1024,
  maxTotalFactorStates: 4096,
  maxProofNodes: 100000,
  maxProofWork: 2_000_000,
  maxWork: 2_000_000,
};
function model(groups: ReadonlyArray<{ m: number; n: number }>): AssignmentProblem {
  const taskTags = groups.flatMap((g, i) => Array.from({ length: g.m }, () => i)),
    agentTags = groups.flatMap((g, i) => Array.from({ length: g.n }, () => i));
  const m = taskTags.length,
    n = agentTags.length;
  return {
    taskIds: Array.from({ length: m }, (_, i) => 't' + i),
    agentIds: Array.from({ length: n }, (_, i) => 'a' + i),
    weights: Array.from({ length: m }, (_, t) =>
      Array.from({ length: n }, (_, a) => ((t * 17 + a * 13) % 23) - 11),
    ),
    ineligible: taskTags.map((t) => agentTags.map((a) => t !== a)),
    couplings: new Map(),
    penaltyOneHot: 100,
    penaltyCapacity: 100,
  };
}
function check(request: FactorizedQaoaReferenceRequest) {
  const r = factor(request),
    p = request.problem,
    full = buildSubspaceModel(p, {
      objectivePrecision: 'exact-centered',
      mixerHamiltonian: request.mixer,
      ...(request.mixerTopology === undefined ? {} : { mixerTopology: request.mixerTopology }),
    });
  assert.ok(full?.exactCenteredCost);
  const state = new SubspaceState(full.dimension);
  state.setUniform();
  for (let k = 0; k < request.gammas.length; k++) {
    state.applyCostPhase(request.gammas[k]!, full.exactCenteredCost.normalized);
    for (const g of full.mixers)
      if (request.mixer === 'laplacian') state.applyFiberLaplacian(g, request.betas[k]!);
      else state.applyFiberMixer(g, request.betas[k]!);
  }
  const probabilities = state.probabilities(),
    sum = probabilities.reduce((a, b) => a + b, 0);
  let mean = 0;
  for (let i = 0; i < full.dimension; i++) {
    const assignment = [...full.assignmentAt.subarray(i * full.m, (i + 1) * full.m)];
    let expected = 1;
    for (const f of r.factors) {
      const tasks = f.taskIds.map((id) => p.taskIds.indexOf(id));
      const local = tasks.map((t) => f.agentIds.indexOf(p.agentIds[assignment[t]!]!));
      let found = -1;
      for (let j = 0; j < f.dimension; j++)
        if (local.every((a, t) => a === f.assignmentAt[j * tasks.length + t])) {
          found = j;
          break;
        }
      assert.ok(found >= 0);
      expected *= f.probabilities[found]!;
    }
    assert.ok(Math.abs(expected - probabilities[i]! / sum) < 2e-12);
    mean += (-full.energies[i]! * probabilities[i]!) / sum;
  }
  assert.ok(Math.abs(r.meanWelfare! - mean) < 2e-11);
  assert.equal(r.globalFeasibleDimension, String(full.dimension));
  return r;
}
test('global normalized phase and swap mixer factorize without separately normalizing factors', () => {
  const p = model([
    { m: 2, n: 2 },
    { m: 2, n: 2 },
  ]);
  p.couplings.set(couplingKey(0, 1 * 4 + 1, 16), 3);
  const r = check({ problem: p, ...options });
  assert.equal(r.globalMoveOrSwap, 'swap');
  assert.ok(r.factors.every((x) => x.applyLocalMixers));
  assert.equal(r.globalFeasibleDimension, '4');
  assert.equal(r.sumFactorDimensions, 4);
});
test('globally move-only circuit does not substitute swap mixer on a full local component', () => {
  const p = model([
    { m: 2, n: 2 },
    { m: 1, n: 2 },
  ]);
  const r = check({ problem: p, ...options });
  assert.equal(r.globalMoveOrSwap, 'move');
  assert.deepEqual(
    r.factors.map((x) => x.applyLocalMixers),
    [false, true],
  );
  assert.ok(r.factors[0]!.probabilities.every((x) => Math.abs(x - 0.5) < 1e-12));
});
test('32 bounded independent full feasible state simulations agree across signed costs and both mixer choices', () => {
  let seed = 891;
  const rng = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 9) % n;
  };
  for (let c = 0; c < 32; c++) {
    const p = model([
        { m: 1 + rng(2), n: 2 },
        { m: 1, n: 1 + rng(3) },
      ]),
      n = p.agentIds.length,
      N = p.taskIds.length * n;
    for (let t = 0; t < p.taskIds.length; t++)
      for (let a = 0; a < n; a++) p.weights[t]![a] = rng(31) - 15;
    if (p.taskIds[1] && p.ineligible[1]![0] === false)
      p.couplings.set(couplingKey(0, n + 1, N), rng(17) - 8);
    check({
      problem: p,
      ...options,
      gammas: [rng(31) / 10],
      betas: [rng(15) / 10],
      mixer: rng(2) === 1 ? 'laplacian' : 'adjacency',
    });
  }
});
test('one million joint basis states are represented by 40 factor states; joint read counts use actual full sampled assignments', () => {
  const p = model(Array.from({ length: 20 }, () => ({ m: 2, n: 2 })));
  const r = factor({ problem: p, ...options, shots: 32 });
  assert.equal(r.globalFeasibleDimension, '1048576');
  assert.equal(r.sumFactorDimensions, 40);
  const rng = mulberry32(options.seed);
  let max: bigint | null = null,
    best: number[] | null = null,
    count = 0;
  for (let shot = 0; shot < 32; shot++) {
    const assignment = new Array<number>(40).fill(-1);
    for (const f of r.factors) {
      const u = rng();
      let cum = 0,
        index = f.probabilities.length - 1;
      for (let i = 0; i < f.probabilities.length; i++) {
        cum += f.probabilities[i]!;
        if (u < cum) {
          index = i;
          break;
        }
      }
      for (let t = 0; t < f.taskIds.length; t++)
        assignment[p.taskIds.indexOf(f.taskIds[t]!)] = p.agentIds.indexOf(
          f.agentIds[f.assignmentAt[index * f.taskIds.length + t]!]!,
        );
    }
    assert.ok(isValidAssignment(p, assignment));
    const w = exactPartialAssignmentWelfare(p, assignment);
    if (max === null || w > max) {
      max = w;
      best = assignment;
      count = 1;
    } else if (best !== null && assignment.every((a, i) => a === best![i])) count++;
  }
  assert.deepEqual(r.selectedAssignment, best);
  assert.equal(r.selectedWelfareUnits, String(max));
  assert.equal(r.observedSelectedOccurrences, count);
  assert.equal(r.observedJointReads, 32);
  assert.equal(r.hardwareAdvantageClaimAllowed, false);
});
test('nonfactorizable cross-interaction or exhausted work cannot yield a fixed-angle factor claim', () => {
  const p = model([
    { m: 1, n: 2 },
    { m: 1, n: 2 },
  ]);
  assert.throws(() => factor({ problem: p, ...options, maxWork: 1 }), /work bound/);
  p.couplings.set(couplingKey(0, 6, 8), 1);
  assert.throws(() => factor({ problem: p, ...options }), /factorization proof required/);
});

test('common-angle mean optimization never exceeds work/evaluation cap and replays final global energy', () => {
  const p = model([
      { m: 2, n: 2 },
      { m: 2, n: 2 },
    ]),
    initial = { ...options, problem: p, shots: 16 };
  const fixed = factor(initial),
    optimized = factor({ ...initial, optimization: { maxEvaluations: 40, restarts: 2 } });
  const evidence = optimized.optimizationEvidence!;
  assert.ok(evidence.evaluations <= 40);
  assert.equal(evidence.initialExpectationNormalized, fixed.normalizedMeanEnergy);
  assert.ok(optimized.normalizedMeanEnergy <= fixed.normalizedMeanEnergy);
  assert.equal(evidence.finalExpectationNormalized, optimized.normalizedMeanEnergy);
  assert.equal(optimized.observedJointReads, 16);
  assert.equal(optimized.idealFactorizedFixedAngleOnly, false);
  const replay = check({
    ...initial,
    gammas: optimized.angles.gammas,
    betas: optimized.angles.betas,
  });
  assert.equal(replay.normalizedMeanEnergy, optimized.normalizedMeanEnergy);
  // Two two-state factors, two layers, one mixer each: one evaluation
  // reserves 24 units, independent of the output arrays and actual shots.
  const capped = factor({
    ...initial,
    maxWork: fixed.work + 24,
    optimization: { maxEvaluations: 100, restarts: 2 },
  });
  assert.equal(capped.optimizationEvidence?.effectiveEvaluationLimit, 1);
  assert.equal(capped.optimizationEvidence?.evaluations, 1);
  assert.ok(capped.work <= fixed.work + 24);
  assert.deepEqual(capped.angles, { gammas: initial.gammas, betas: initial.betas });
  assert.throws(
    () =>
      factor({
        ...initial,
        maxWork: fixed.work,
        optimization: { maxEvaluations: 100, restarts: 2 },
      }),
    /Insufficient work/,
  );
});

test('explicit combined move and occupied-swap topology also factorizes without omitting full-factor swaps', () => {
  const p = model([
    { m: 2, n: 2 },
    { m: 1, n: 2 },
  ]);
  const r = check({ problem: p, ...options, mixerTopology: 'move-and-swap' });
  assert.equal(r.globalMoveOrSwap, 'move-and-swap');
  assert.ok(r.factors.every((f) => f.applyLocalMixers));
  assert.ok(r.factors[0]!.probabilities.some((x) => Math.abs(x - 0.5) > 1e-5));
});

test('exact convolved global CVaR agrees with independent full-state lower-tail computation and is not additive', () => {
  const p = model([
      { m: 2, n: 2 },
      { m: 2, n: 2 },
    ]),
    cvar = {
      alpha: 0.5,
      maxBins: 100,
      maxRationalBits: 4096,
      maxConvolutionWorkPerEvaluation: 1000,
    };
  const request = { ...options, problem: p, shots: 16, cvar },
    r = factor(request);
  const full = buildSubspaceModel(p, { objectivePrecision: 'exact-centered' });
  assert.ok(full?.exactCenteredCost);
  const state = new SubspaceState(full.dimension);
  state.setUniform();
  for (let k = 0; k < request.gammas.length; k++) {
    state.applyCostPhase(request.gammas[k]!, full.exactCenteredCost.normalized);
    for (const g of full.mixers) state.applyFiberMixer(g, request.betas[k]!);
  }
  const weights = state.probabilities(),
    mass = weights.reduce((a, b) => a + b, 0);
  const bins = Array.from(weights, (p, i) => ({
    energy: full.exactCenteredCost!.normalized[i]!,
    probability: p / mass,
  })).sort((a, b) => a.energy - b.energy);
  let remaining = cvar.alpha,
    weighted = 0;
  for (const x of bins) {
    const take = Math.min(remaining, x.probability);
    weighted += take * x.energy;
    remaining -= take;
    if (remaining <= 0) break;
  }
  assert.ok(Math.abs(r.normalizedObjectiveEnergy - weighted / cvar.alpha) < 2e-12);
  assert.equal(r.objectiveKind, 'global-lower-tail-cvar');
  assert.ok(r.cvarEvidence?.jointBins);
  assert.ok(r.normalizedObjectiveEnergy <= r.normalizedMeanEnergy + 1e-15);
  const optimized = factor({ ...request, optimization: { maxEvaluations: 6, restarts: 1 } });
  assert.ok(
    optimized.optimizationEvidence!.finalObjectiveNormalized <=
      optimized.optimizationEvidence!.initialObjectiveNormalized,
  );
  assert.equal(optimized.optimizationEvidence?.finalExpectationNormalized, undefined);
  assert.equal(optimized.observedJointReads, 16);
  assert.equal(optimized.idealFactorizedMeanObjectiveOnly, false);
  assert.throws(() => factor({ ...request, cvar: { ...cvar, maxBins: 1 } }), /bin budget/);
  assert.throws(
    () => factor({ ...request, cvar: { ...cvar, maxConvolutionWorkPerEvaluation: 1 } }),
    /work budget/,
  );
});

test('shared preallocation caps cannot be multiplied by the number of proven factors', () => {
  const p = model(Array.from({ length: 20 }, () => ({ m: 2, n: 2 })));
  const r = factor({ ...options, problem: p, shots: 4 });
  assert.equal(r.buildEvidence.exactCostWork, 360);
  assert.equal(r.buildEvidence.reservedFiberEntries, 80);
  assert.throws(
    () => factor({ ...options, problem: p, shots: 4, maxExactFactorCostWork: 359 }),
    /Aggregate factor model/,
  );
  assert.throws(
    () => factor({ ...options, problem: p, shots: 4, maxFiberEntries: 79 }),
    /Aggregate factor model/,
  );
  assert.equal(
    factor({ ...options, problem: p, shots: 4, maxExactFactorCostWork: 360, maxFiberEntries: 80 })
      .globalFeasibleDimension,
    '1048576',
  );
  const rect = model([
    { m: 2, n: 3 },
    { m: 2, n: 3 },
  ]);
  const combined = factor({ ...options, problem: rect, mixerTopology: 'move-and-swap', shots: 4 });
  assert.ok(combined.buildEvidence.rectangularSwapWork > 0);
  assert.throws(
    () =>
      factor({
        ...options,
        problem: rect,
        mixerTopology: 'move-and-swap',
        shots: 4,
        maxRectangularSwapWork: combined.buildEvidence.rectangularSwapWork - 1,
      }),
    /Aggregate factor model/,
  );
});

test('global exact inclusive target probability agrees with dense state and actual shots', () => {
  const p = model([
    { m: 2, n: 2 },
    { m: 2, n: 2 },
  ]);
  const r = factor({
    ...options,
    problem: p,
    targetProbability: {
      welfareThreshold: 0,
      maxBins: 128,
      maxRationalBits: 16384,
      maxConvolutionWorkPerEvaluation: 10000,
    },
  });
  const full = buildSubspaceModel(p, { objectivePrecision: 'exact-centered' });
  assert.ok(full);
  const state = new SubspaceState(full.dimension);
  state.setUniform();
  for (let k = 0; k < options.gammas.length; k++) {
    state.applyCostPhase(options.gammas[k]!, full.exactCenteredCost!.normalized);
    for (const mixer of full.mixers) state.applyFiberMixer(mixer, options.betas[k]!);
  }
  const probs = state.probabilities(),
    mass = probs.reduce((a, b) => a + b, 0);
  let expected = 0;
  for (let i = 0; i < full.dimension; i++)
    if (full.exactCenteredCost!.energyUnits[i]! <= 0n) expected += probs[i]! / mass;
  const evidence = r.targetEvidence!;
  const exact =
    Number(evidence.idealSingleReadProbability.numerator) /
    Number(evidence.idealSingleReadProbability.denominator);
  assert.ok(Math.abs(exact - expected) < 1e-12);
  assert.ok(Math.abs(r.normalizedObjectiveEnergy - (1 - expected)) < 1e-12);
  assert.equal(r.objectiveKind, 'global-target-probability');
  assert.equal(evidence.observedTargetFrequency, evidence.observedTargetHits / options.shots);
  assert.equal(evidence.observedTargetHits > 0, BigInt(r.selectedWelfareUnits) >= 0n);
  assert.equal(
    BigInt(evidence.idealNoHitProbability.baseNumerator) +
      BigInt(evidence.idealSingleReadProbability.numerator),
    BigInt(evidence.idealSingleReadProbability.denominator),
  );
});
