import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateBudgetedAssignmentShotSolution,
  type AssignmentSolutionCostProfile,
} from '../src/research/assignment-shot-solution.js';
import {
  optimizeAssignmentQaoaBudgeted,
  type BudgetedAssignmentQaoaRequest,
} from '../src/research/budgeted-assignment-qaoa.js';
import { isValidAssignment, type AssignmentProblem } from '../src/core/quantum-optimizer.js';
import { toQiskitProgramFromSolution } from '../src/core/qpu/qiskit-export.js';
const p: AssignmentProblem = {
  taskIds: ['t'],
  agentIds: ['a', 'b', 'c'],
  weights: [[2, 3, 1]],
  ineligible: [[true, false, false]],
  couplings: new Map(),
  penaltyOneHot: 5,
  penaltyCapacity: 5,
};
const q: BudgetedAssignmentQaoaRequest = {
  method: 'adam-spsa',
  layers: 1,
  angleMode: 'multi',
  maxEvaluations: 12,
  maxShots: 12 * 128,
  shotsPerEvaluation: 128,
  validationPairs: 1,
  seed: 4,
  learningRate: 0.02,
  probeRadius: 0.15,
};
test('budgeted fullspace trial retains actual held-out bitstring evidence and exports verified multi-angle circuit', async () => {
  const r = await optimizeAssignmentQaoaBudgeted(p, q);
  assert.equal(r.optimizer.status, 'complete');
  assert.equal(r.optimizer.chargedShots, 1536);
  assert.equal(r.optimizer.iterations, 5);
  assert.equal(r.angles.length, 4);
  assert.equal(r.observedFinalShots, 128);
  assert.ok(r.observedFeasibleShots > 0);
  assert.ok(
    r.observedBestFeasible && isValidAssignment(p, r.observedBestFeasible.assignment.slice()),
  );
  assert.ok(r.observedBestFeasible.occurrences <= r.observedFeasibleShots);
  assert.equal(r.enumeratedHardFeasibleEnergyMinimum, -3);
  assert.equal(r.evidenceOrigin, 'simulated');
  assert.equal(r.finalValidationComplete, true);
  const program = toQiskitProgramFromSolution(p, r);
  assert.match(program, /ANGLE_MODE = "multi"/);
});
test('no feasible observations stay absent and simulation work cap fails closed', async () => {
  const impossible = { ...p, ineligible: [[true, true, true]] };
  const r = await optimizeAssignmentQaoaBudgeted(impossible, q);
  assert.equal(r.observedFeasibleShots, 0);
  assert.equal(r.observedBestFeasible, null);
  assert.equal(r.enumeratedHardFeasibleEnergyMinimum, null);
  await assert.rejects(
    () => optimizeAssignmentQaoaBudgeted(p, { ...q, maxSimulatorWork: 1 }),
    /work budget/,
  );
});

test('already aborted trial never runs an extra offline state evaluation', async () => {
  const controller = new AbortController();
  controller.abort();
  const r = await optimizeAssignmentQaoaBudgeted(p, { ...q, signal: controller.signal });
  assert.equal(r.optimizer.status, 'aborted');
  assert.equal(r.optimizer.attemptedEvaluations, 0);
  assert.equal(r.offlineNoiselessExpectation, null);
  assert.equal(r.observedBestFeasible, null);
  assert.equal(r.finalValidationComplete, false);
});

test('hard target is computed from same raw held-out histogram, not repaired assignments', async () => {
  const r = await optimizeAssignmentQaoaBudgeted(p, q),
    cost: AssignmentSolutionCostProfile = {
      origin: 'simulated',
      classicalPreparationMs: 0,
      compilationMs: 0,
      trainingMs: 10,
      validationMs: 2,
      trainingEvaluations: 10,
      trainingShots: 1280,
      validationShots: 256,
      perShotQuantumMs: 0.1,
      perBatchOverheadMs: 0,
      perBatchQueueMs: 0,
      maxShotsPerBatch: 100,
    };
  const quality = { problem: p, approximationNumerator: 1, approximationDenominator: 1 };
  const result = evaluateBudgetedAssignmentShotSolution(quality, r, cost);
  assert.equal(result.shots, r.observedFinalShots);
  assert.equal(result.feasibleShots, r.observedFeasibleShots);
  assert.ok(result.successShots <= result.feasibleShots);
  assert.throws(
    () =>
      evaluateBudgetedAssignmentShotSolution(
        quality,
        { ...r, observedFinalHistogram: [...r.observedFinalHistogram].reverse() },
        cost,
      ),
    /provenance/,
  );
  assert.throws(
    () => evaluateBudgetedAssignmentShotSolution(quality, { ...r, observedFeasibleShots: 0 }, cost),
    /disagrees/,
  );
  assert.throws(
    () =>
      evaluateBudgetedAssignmentShotSolution(
        { ...quality, problem: { ...p, weights: [[1, 1, 1]] } },
        r,
        cost,
      ),
    /provenance/,
  );
});
