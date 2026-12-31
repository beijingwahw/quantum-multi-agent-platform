import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateBudgetedAssignmentShotSolution,
  type AssignmentSolutionCostProfile,
} from '../src/research/assignment-shot-solution.js';
import {
  optimizeAssignmentQaoaBudgeted,
  budgetedFinalValidationDigest,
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

test('held-out hard assignment ranking and optimal mass use exact welfare, not rounded energy ties', async () => {
  const p: AssignmentProblem = {
    taskIds: ['t0', 't1'],
    agentIds: ['a0', 'a1'],
    weights: [
      [1e16, 1e16],
      [0, 1],
    ],
    ineligible: [
      [false, false],
      [false, false],
    ],
    couplings: new Map(),
    penaltyOneHot: 4,
    penaltyCapacity: 4,
  };
  const r = await optimizeAssignmentQaoaBudgeted(p, {
    ...q,
    angleMode: 'layer',
    maxEvaluations: 4,
    maxShots: 4096,
    shotsPerEvaluation: 1024,
    initialAngles: [0, 0],
  });
  assert.equal(r.observedBestFeasible?.bits, 9);
  assert.equal(
    r.observedBestFeasible?.exactWelfareNumerator,
    r.enumeratedHardFeasibleWelfare?.numerator,
  );
  assert.ok(r.offlineNoiselessHardOptimalMass! < r.offlineNoiselessFeasibleMass!);
});
test('the circuit and exact held-out objective use the same frozen input after asynchronous caller mutation', async () => {
  const p0 = structuredClone(p),
    ref = await optimizeAssignmentQaoaBudgeted(p0, q);
  const mutable = structuredClone(p),
    request = { ...q };
  const pending = optimizeAssignmentQaoaBudgeted(mutable, request);
  mutable.weights[0]![1] = -123;
  mutable.taskIds[0] = 'changed';
  request.validationPairs = 7;
  const result = await pending;
  assert.deepEqual(result.circuitProvenance, ref.circuitProvenance);
  assert.deepEqual(result.observedBestFeasible, ref.observedBestFeasible);
  assert.equal(result.finalValidationExecutionId, ref.finalValidationExecutionId);
});

test('even recomputed histogram integrity cannot hide discarded shots or forge the best hard witness', async () => {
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
  const h = r.observedFinalHistogram.map((x) => ({ ...x }));
  h[0]!.count--;
  const bad = {
    ...r,
    observedFinalHistogram: h,
    observedFinalShots: r.observedFinalShots - 1,
    finalValidationExecutionId: budgetedFinalValidationDigest(
      r.circuitProvenance.circuitDigest,
      r.optimizer,
      h,
    ),
  };
  assert.throws(() => evaluateBudgetedAssignmentShotSolution(quality, bad, cost), /counts/);
  assert.throws(
    () =>
      evaluateBudgetedAssignmentShotSolution(
        quality,
        { ...r, observedBestFeasible: { ...r.observedBestFeasible!, occurrences: 999 } },
        cost,
      ),
    /witness/,
  );
  assert.throws(
    () =>
      evaluateBudgetedAssignmentShotSolution(
        quality,
        { ...r, enumeratedHardFeasibleWelfare: { numerator: '1', exponent2: -1074 } },
        cost,
      ),
    /optimum/,
  );
});

test('equal-count rehashed simulator histogram is rejected by replay of the final circuit and seeds', async () => {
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
  const h = r.observedFinalHistogram.map((x) => ({ ...x })),
    badRows = h.filter((x) => x.bits !== '010' && x.bits !== '001');
  assert.ok(badRows.length >= 2 && badRows[0]!.count > 1);
  badRows[0]!.count--;
  badRows[1]!.count++;
  const bad = {
    ...r,
    observedFinalHistogram: h,
    finalValidationExecutionId: budgetedFinalValidationDigest(
      r.circuitProvenance.circuitDigest,
      r.optimizer,
      h,
    ),
  };
  assert.throws(
    () => evaluateBudgetedAssignmentShotSolution(quality, bad, cost),
    /deterministic replay/,
  );
});
