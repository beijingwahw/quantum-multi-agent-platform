import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calibrateAssignmentDyadicPenaltyFrontier } from '../src/research/assignment-dyadic-penalty.js';
import { evaluateAssignmentPenaltyEnvelope } from '../src/research/assignment-penalty-envelope.js';
import { exactBinary64Units } from '../src/research/assignment-qubo-milp-evidence.js';
import { couplingKey, type AssignmentProblem } from '../src/core/quantum-optimizer.js';

const p: AssignmentProblem = {
  taskIds: ['t0', 't1'],
  agentIds: ['a0', 'a1', 'a2'],
  weights: [
    [0.3, 1.1, 12.2],
    [0.7, 1.3, -0.1],
  ],
  ineligible: [
    [false, false, true],
    [false, false, false],
  ],
  couplings: new Map([[couplingKey(0, 4, 6), 0.17]]),
  penaltyOneHot: 0,
  penaltyCapacity: 0,
};
const req = {
  additiveTolerance: 0.2,
  maxIntegerPenalty: 100,
  maxStates: 65536,
  maxCompiledVerifications: 8,
};
test('fractional binary64 welfare produces actual compiled strict near-optimal separation', () => {
  const result = calibrateAssignmentDyadicPenaltyFrontier(p, req);
  assert.equal(result.status, 'exact-primitive-and-compiled-separation');
  assert.ok(result.calibrated);
  assert.equal(p.penaltyOneHot, 0);
  const check = evaluateAssignmentPenaltyEnvelope(result.calibrated);
  assert.ok(
    BigInt(check.compiledConfiguredMarginNumerator!) > exactBinary64Units(req.additiveTolerance),
  );
  assert.ok(
    BigInt(check.primitiveConfiguredMarginNumerator!) > exactBinary64Units(req.additiveTolerance),
  );
  assert.ok(
    result.frontier.every(
      (x, i) =>
        i === 0 ||
        (x.capacity > result.frontier[i - 1]!.capacity &&
          x.oneHot < result.frontier[i - 1]!.oneHot),
    ),
  );
});
test('independent integer grid of exact dyadic class inequalities reproduces 32 complete Pareto frontiers', () => {
  let seed = 37;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  const unit = 1n << 1074n;
  for (let k = 0; k < 32; k++) {
    const problem = {
      ...p,
      weights: Array.from({ length: 2 }, () =>
        Array.from({ length: 3 }, () => (draw(41) - 20) / 10),
      ),
      ineligible: Array.from({ length: 2 }, (_, i) =>
        Array.from({ length: 3 }, (_, j) => i !== j && draw(4) === 0),
      ),
      couplings: new Map<number, number>(),
    };
    for (let i = 0; i < 6; i++)
      for (let j = i + 1; j < 6; j++)
        if (draw(8) === 0) problem.couplings.set(couplingKey(i, j, 6), (draw(21) - 10) / 20);
    const request = { ...req, maxIntegerPenalty: 20, additiveTolerance: (1 + draw(5)) / 10 };
    const envelope = evaluateAssignmentPenaltyEnvelope(problem),
      eps = exactBinary64Units(request.additiveTolerance);
    assert.equal(envelope.status, 'complete');
    const expected: Array<{ oneHot: number; capacity: number }> = [];
    let prior = Infinity;
    for (let b = 0; b <= request.maxIntegerPenalty; b++)
      for (let a = 0; a <= request.maxIntegerPenalty; a++) {
        if (
          envelope.violationClasses.every(
            (c) =>
              BigInt(a * c.oneHotAndEligibilityUnits + b * c.capacityUnits) * unit >
              BigInt(c.welfareExcessOverBestFeasibleNumerator) + eps,
          )
        ) {
          if (a < prior) {
            prior = a;
            expected.push({ oneHot: a, capacity: b });
          }
          break;
        }
      }
    const r = calibrateAssignmentDyadicPenaltyFrontier(problem, request);
    assert.deepEqual(
      r.frontier.map((x) => ({ oneHot: x.oneHot, capacity: x.capacity })),
      expected,
    );
    if (r.calibrated) {
      const check = evaluateAssignmentPenaltyEnvelope(r.calibrated);
      assert.ok(BigInt(check.compiledConfiguredMarginNumerator!) > eps);
    }
  }
});
test('hard infeasibility, tiny coefficient cap and work limit are separately reported', () => {
  const hard = {
    ...p,
    agentIds: ['a0'],
    weights: [[1], [2]],
    ineligible: [[false], [false]],
    couplings: new Map<number, number>(),
  };
  assert.equal(calibrateAssignmentDyadicPenaltyFrontier(hard, req).status, 'hard-infeasible');
  assert.equal(
    calibrateAssignmentDyadicPenaltyFrontier(p, { ...req, maxIntegerPenalty: 0 }).status,
    'no-primitive-separation-within-cap',
  );
  assert.equal(
    calibrateAssignmentDyadicPenaltyFrontier(p, { ...req, maxStates: 1 }).status,
    'budget-exhausted',
  );
});

test('optional rounded Ising proof stays inside the same bounded verification frontier and refuses welfare-ambiguous minima', () => {
  const strict = calibrateAssignmentDyadicPenaltyFrontier(p, {
    ...req,
    requireRoundedIsingProof: true,
  });
  assert.equal(strict.status, 'exact-primitive-and-compiled-separation');
  if (strict.status !== 'exact-primitive-and-compiled-separation') assert.fail();
  assert.equal(strict.isingProof?.status, 'complete');
  assert.equal(strict.isingProof?.allFeasibleGroundStatesHardOptimal, true);
  assert.ok(
    strict.isingVerificationCount <= strict.verificationCount &&
      strict.verificationCount <= req.maxCompiledVerifications,
  );
  const tiny: AssignmentProblem = {
    taskIds: ['t'],
    agentIds: ['a', 'b'],
    weights: [[1, 1 + Number.EPSILON]],
    ineligible: [[false, false]],
    couplings: new Map(),
    penaltyOneHot: 10,
    penaltyCapacity: 0,
  };
  const legacy = calibrateAssignmentDyadicPenaltyFrontier(tiny, {
    ...req,
    maxCompiledVerifications: 1,
  });
  assert.equal(legacy.status, 'exact-primitive-and-compiled-separation');
  const actual = calibrateAssignmentDyadicPenaltyFrontier(tiny, {
    ...req,
    maxCompiledVerifications: 1,
    requireRoundedIsingProof: true,
  });
  assert.equal(actual.status, 'ising-separation-not-certified');
  assert.equal(actual.calibrated, null);
});
