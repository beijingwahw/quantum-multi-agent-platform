import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AssignmentProblem } from '../src/core/quantum-optimizer.js';
import {
  defaultPenalties,
  computeEnergies,
  decodeAssignment,
  isValidAssignment,
} from '../src/core/quantum-optimizer.js';
import { evaluateAssignmentPenaltyEnvelope } from '../src/research/assignment-penalty-envelope.js';
const unit = (v: number) => (BigInt(v) << 1074n).toString();
const base: AssignmentProblem = {
  taskIds: ['t'],
  agentIds: ['a', 'b'],
  weights: [[2, 3]],
  ineligible: [[false, false]],
  couplings: new Map(),
  penaltyOneHot: 2,
  penaltyCapacity: 2,
};
test('strict uniform threshold distinguishes invalid optimum tie from a feasible-only ground space', () => {
  const tie = evaluateAssignmentPenaltyEnvelope(base);
  assert.equal(tie.status, 'complete');
  assert.equal(tie.uniformThreshold?.numerator, unit(2));
  assert.equal(tie.uniformThreshold?.denominator, 1);
  assert.equal(tie.uniformThreshold?.approximate, 2);
  assert.equal(tie.uniformThreshold?.minimumNonnegativeIntegerPenalty, 3);
  assert.equal(tie.uniformThreshold?.strict, true);
  assert.equal(tie.primitiveConfiguredMarginNumerator, '0');
  assert.equal(tie.compiledConfiguredMarginNumerator, '0');
  assert.equal(tie.primitiveAllGroundStatesHardFeasible, false);
  assert.equal(tie.compiledAllGroundStatesHardFeasible, false);
  const greater = evaluateAssignmentPenaltyEnvelope({
    ...base,
    penaltyOneHot: 2.5,
    penaltyCapacity: 2.5,
  });
  assert.equal(greater.primitiveAllGroundStatesHardFeasible, true);
  assert.equal(greater.compiledAllGroundStatesHardFeasible, true);
  const weak = evaluateAssignmentPenaltyEnvelope({ ...base, penaltyOneHot: 1, penaltyCapacity: 1 });
  assert.equal(weak.primitiveConfiguredMarginNumerator, unit(-1));
});
test('forbidden-cell and capacity classes produce distinct sharp inequalities', () => {
  const forbidden = evaluateAssignmentPenaltyEnvelope({
    ...base,
    weights: [[10, 3]],
    ineligible: [[true, false]],
  });
  assert.equal(forbidden.uniformThreshold?.approximate, 3.5);
  assert.equal(forbidden.uniformThreshold?.minimumNonnegativeIntegerPenalty, 4);
  assert.deepEqual(forbidden.uniformThreshold?.witnessBits, [1, 0]);
  assert.ok(
    forbidden.violationClasses.some(
      (c) => c.oneHotAndEligibilityUnits === 2 && c.capacityUnits === 0,
    ),
  );
  const p: AssignmentProblem = {
    taskIds: ['t1', 't2'],
    agentIds: ['a', 'b'],
    weights: [
      [5, 1],
      [5, 1],
    ],
    ineligible: [
      [false, false],
      [false, false],
    ],
    couplings: new Map(),
    penaltyOneHot: 10,
    penaltyCapacity: 4,
  };
  const cap = evaluateAssignmentPenaltyEnvelope(p);
  assert.ok(
    cap.violationClasses.some(
      (c) =>
        c.oneHotAndEligibilityUnits === 0 &&
        c.capacityUnits === 1 &&
        c.welfareExcessOverBestFeasibleNumerator === unit(4),
    ),
  );
  assert.equal(cap.primitiveConfiguredMarginNumerator, '0');
  assert.equal(cap.compiledAllGroundStatesHardFeasible, false);
});
test('integer fixtures match independent aligned energy table margins', () => {
  let state = 42;
  const rng = (n: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state >>> 8) % n;
  };
  for (let trial = 0; trial < 30; trial++) {
    const p: AssignmentProblem = {
      taskIds: ['x', 'y'],
      agentIds: ['a', 'b', 'c'],
      weights: Array.from({ length: 2 }, () => Array.from({ length: 3 }, () => rng(11) - 5)),
      ineligible: [
        [false, rng(2) === 1, false],
        [rng(2) === 1, false, false],
      ],
      couplings: new Map(),
      penaltyOneHot: rng(6),
      penaltyCapacity: rng(6),
    };
    const r = evaluateAssignmentPenaltyEnvelope(p),
      info = computeEnergies(p, 'hardware-qubo');
    let valid = Infinity,
      invalid = Infinity;
    for (let state = 0; state < info.dim; state++) {
      const e = info.energies[state]!;
      if (isValidAssignment(p, decodeAssignment(state, 2, 3))) valid = Math.min(valid, e);
      else invalid = Math.min(invalid, e);
    }
    assert.equal(r.compiledConfiguredMarginNumerator, unit(invalid - valid));
    assert.equal(r.primitiveConfiguredMarginNumerator, r.compiledConfiguredMarginNumerator);
    const penalty = defaultPenalties(p);
    const safe = evaluateAssignmentPenaltyEnvelope({
      ...p,
      penaltyOneHot: penalty.oneHot,
      penaltyCapacity: penalty.capacity,
    });
    assert.equal(safe.compiledAllGroundStatesHardFeasible, true);
  }
});
test('hard-infeasible models cannot be repaired by penalties; bounded search cannot manufacture a proof', () => {
  assert.equal(
    evaluateAssignmentPenaltyEnvelope({ ...base, ineligible: [[true, true]] }).status,
    'hard-infeasible',
  );
  const r = evaluateAssignmentPenaltyEnvelope(base, 0);
  assert.equal(r.status, 'budget-exhausted');
  assert.equal(r.uniformThreshold, null);
  assert.equal(r.compiledAllGroundStatesHardFeasible, null);
});
