import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyAssignmentQualityTarget,
  evaluateAssignmentShotSolution,
  type AssignmentQualityTargetRequest,
  type AssignmentSolutionCostProfile,
} from '../src/research/assignment-shot-solution.js';
import {
  decodeAssignment,
  isValidAssignment,
  type AssignmentProblem,
} from '../src/core/quantum-optimizer.js';
import { evaluateAssignmentQuboBits } from '../src/research/assignment-qubo-milp-evidence.js';
const p: AssignmentProblem = {
  taskIds: ['t'],
  agentIds: ['a', 'b', 'c'],
  weights: [[10, 4, 1]],
  ineligible: [[true, false, false]],
  couplings: new Map(),
  penaltyOneHot: 1,
  penaltyCapacity: 1,
};
const q: AssignmentQualityTargetRequest = {
  problem: p,
  approximationNumerator: 1,
  approximationDenominator: 1,
};
const cost: AssignmentSolutionCostProfile = {
  origin: 'synthetic',
  classicalPreparationMs: 2,
  compilationMs: 3,
  trainingMs: 5,
  validationMs: 7,
  trainingEvaluations: 10,
  trainingShots: 1000,
  validationShots: 100,
  perShotQuantumMs: 0.1,
  perBatchOverheadMs: 2,
  perBatchQueueMs: 4,
  maxShotsPerBatch: 10,
};
test('finite penalty invalid low-energy shots never count toward hard-feasible quality target', () => {
  const r = certifyAssignmentQualityTarget(q);
  assert.equal(r.status, 'complete');
  assert.equal(r.hardFeasibleStates, 2);
  assert.equal(r.targetStates, 1);
  assert.equal(r.uniformTargetSuccessProbability, 1 / 8);
  const artifact = {
    targetDigest: r.targetDigest,
    evidenceOrigin: 'synthetic' as const,
    executionId: 'sample',
    outcomes: [
      { bits: '100', count: 70 },
      { bits: '001', count: 10 },
      { bits: '010', count: 20 },
    ],
  };
  const result = evaluateAssignmentShotSolution(q, artifact, cost, 0.05, 0.99);
  assert.equal(result.shots, 100);
  assert.equal(result.feasibleShots, 30);
  assert.equal(result.successShots, 20);
  assert.equal(result.empiricalSuccessProbability, 0.2);
  assert.equal(result.expectedShotsToFirstSuccess, 5);
  assert.equal(result.confidenceFailureProbability, 0.05);
  assert.ok(
    result.successProbabilityInterval[0] < 0.2 && result.successProbabilityInterval[1] > 0.2,
  );
  assert.ok(
    result.conservative!.shots > result.point!.shots &&
      result.point!.shots > result.optimistic!.shots,
  );
  assert.equal(result.point!.inclusiveMs - result.point!.marginalMs, 17);
  assert.equal(result.point!.batches, Math.ceil(result.point!.shots / 10));
});
test('zero observed success never claims finite conservative shots, all-success upper bound and target mismatch', () => {
  const r = certifyAssignmentQualityTarget(q),
    artifact = {
      targetDigest: r.targetDigest,
      evidenceOrigin: 'synthetic' as const,
      executionId: 'a',
      outcomes: [{ bits: '100', count: 50 }],
    };
  const zero = evaluateAssignmentShotSolution(q, artifact, cost);
  assert.equal(zero.point, null);
  assert.equal(zero.conservative, null);
  assert.ok(zero.optimistic !== null);
  const all = evaluateAssignmentShotSolution(
    q,
    { ...artifact, outcomes: [{ bits: '010', count: 50 }] },
    cost,
  );
  assert.equal(all.point?.shots, 1);
  assert.equal(all.successProbabilityInterval[1], 1);
  assert.throws(
    () => evaluateAssignmentShotSolution({ ...q, approximationNumerator: 0 }, artifact, cost),
    /context/,
  );
  assert.throws(
    () => evaluateAssignmentShotSolution(q, artifact, { ...cost, origin: 'measured' }),
    /context/,
  );
});
test('flat hard feasible objective permits all feasible bitstrings; exhausted and impossible models withhold reports', () => {
  const flat = certifyAssignmentQualityTarget({ ...q, problem: { ...p, weights: [[10, 4, 4]] } });
  assert.equal(flat.hardFeasibleStates, 2);
  assert.equal(flat.targetStates, 2);
  assert.equal(certifyAssignmentQualityTarget({ ...q, maxStates: 1 }).status, 'budget-exhausted');
  const impossible = certifyAssignmentQualityTarget({
    ...q,
    problem: { ...p, ineligible: [[true, true, true]] },
  });
  assert.equal(impossible.status, 'hard-infeasible');
  assert.equal(impossible.targetStates, 0);
});

test('24 seeded hard-feasible quality targets match independent exact bitstring enumeration', () => {
  let seed = 6281;
  const rng = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
  for (let k = 0; k < 24; k++) {
    const problem: AssignmentProblem = {
      taskIds: ['t', 'u'],
      agentIds: ['a', 'b', 'c'],
      weights: Array.from({ length: 2 }, () => Array.from({ length: 3 }, () => rng(11) - 5)),
      ineligible: [
        [rng(2) === 1, false, false],
        [false, rng(2) === 1, false],
      ],
      couplings: new Map(),
      penaltyOneHot: rng(5),
      penaltyCapacity: rng(5),
    };
    const num = rng(5),
      den = 4,
      req = { problem, approximationNumerator: num, approximationDenominator: den };
    const r = certifyAssignmentQualityTarget(req),
      values: bigint[] = [];
    for (let bits = 0; bits < 64; bits++) {
      if (!isValidAssignment(problem, decodeAssignment(bits, 2, 3))) continue;
      values.push(
        BigInt(
          evaluateAssignmentQuboBits(
            problem,
            Array.from({ length: 6 }, (_, i) => (bits >> i) & 1),
          ).exactObjectiveNumerator,
        ),
      );
    }
    const min = values.reduce((a, b) => (a < b ? a : b)),
      max = values.reduce((a, b) => (a > b ? a : b));
    assert.equal(r.exactHardMinNumerator, min.toString());
    assert.equal(r.exactHardMaxNumerator, max.toString());
    assert.equal(r.hardFeasibleStates, values.length);
    assert.equal(
      r.targetStates,
      values.filter((x) => BigInt(den) * (max - x) >= BigInt(num) * (max - min)).length,
    );
  }
});

test('hard quality uses original exact welfare rather than rounded penalty-combined coefficients', () => {
  const p: AssignmentProblem = {
    taskIds: ['t'],
    agentIds: ['a', 'b'],
    weights: [[1, 1 + 2 ** -52]],
    ineligible: [[false, false]],
    couplings: new Map(),
    penaltyOneHot: 1024,
    penaltyCapacity: 1,
  };
  const req = { problem: p, approximationNumerator: 1, approximationDenominator: 1 };
  const hard = certifyAssignmentQualityTarget(req),
    compiled = certifyAssignmentQualityTarget({ ...req, objectiveBasis: 'compiled-energy' });
  assert.equal(hard.targetStates, 1);
  assert.equal(compiled.targetStates, 2);
  assert.notEqual(hard.targetDigest, compiled.targetDigest);
  assert.equal(
    certifyAssignmentQualityTarget({ ...req, problem: { ...p, penaltyOneHot: 2048 } }).targetDigest,
    hard.targetDigest,
  );
  const sample = {
    targetDigest: hard.targetDigest,
    evidenceOrigin: 'synthetic' as const,
    executionId: 'tiny',
    outcomes: [
      { bits: '10', count: 10 },
      { bits: '01', count: 5 },
    ],
  };
  assert.equal(evaluateAssignmentShotSolution(req, sample, cost).successShots, 5);
  assert.throws(
    () =>
      evaluateAssignmentShotSolution({ ...req, objectiveBasis: 'compiled-energy' }, sample, cost),
    /context/,
  );
});
