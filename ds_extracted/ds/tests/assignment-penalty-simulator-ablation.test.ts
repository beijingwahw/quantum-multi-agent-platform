import test from 'node:test';
import assert from 'node:assert/strict';
import { simulateAssignmentPenaltyAblation as simulate } from '../src/research/assignment-penalty-simulator-ablation.js';
import type { AssignmentProblem } from '../src/core/quantum-optimizer.js';
const problem: AssignmentProblem = {
  taskIds: ['t'],
  agentIds: ['a', 'b'],
  weights: [[2, 3]],
  ineligible: [[false, false]],
  couplings: new Map(),
  penaltyOneHot: 2,
  penaltyCapacity: 2,
};
const calibration = {
  additiveTolerance: 0.2,
  maxIntegerPenalty: 20,
  maxStates: 65536,
  maxCompiledVerifications: 8,
  includeLexicographic: true,
  lexicographicMaxWork: 100000,
  lexicographicMaxWeightedSolves: 8,
};
const experiment = {
  method: 'adam-spsa' as const,
  layers: 1,
  angleMode: 'layer' as const,
  maxEvaluations: 8,
  maxShots: 8 * 32,
  shotsPerEvaluation: 32,
  validationPairs: 1,
  seed: 4,
  learningRate: 0.02,
  probeRadius: 0.15,
};
test('matched penalty simulation uses the identical hard objective, seed budget, and raw replayed validation population', async () => {
  const result = await simulate(problem, {
    calibration,
    experiment,
    maxTotalSimulatorWork: 1000000,
  });
  assert.equal(result.status, 'compared');
  assert.ok(result.experiments.length >= 3);
  assert.equal(problem.penaltyOneHot, 2);
  const initial = result.experiments[0]!.report.optimizer.initialParameters;
  for (const run of result.experiments) {
    assert.equal(run.finalHistogramReplayed, true);
    assert.equal(run.report.evidenceOrigin, 'simulated');
    assert.equal(run.report.optimizer.chargedShots, 256);
    assert.equal(run.report.observedFinalShots, 32);
    assert.ok(run.hardOptimalShots! <= run.report.observedFeasibleShots);
    assert.deepEqual(run.report.optimizer.initialParameters, initial);
    assert.equal(
      run.report.enumeratedHardFeasibleWelfare?.numerator,
      result.ablation.hardBestWelfareNumerator,
    );
  }
  assert.equal(
    new Set(result.experiments.map((x) => x.modelDigest)).size,
    result.experiments.length,
  );
});
test('a shared simulator budget blocks all trials before any unequal expenditure', async () => {
  const result = await simulate(problem, { calibration, experiment, maxTotalSimulatorWork: 1 });
  assert.equal(result.status, 'simulator-work-budget-unavailable');
  assert.deepEqual(result.experiments, []);
});
