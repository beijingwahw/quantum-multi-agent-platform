import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  exactPartialAssignmentWelfare as score,
  exactQpuWelfareModel,
} from '../src/core/qpu/exact-assignment-welfare.js';
import { couplingKey, type AssignmentProblem } from '../src/core/quantum-optimizer.js';
import { exactBinary64Units } from '../src/utils/exact-binary64.js';
const p: AssignmentProblem = {
  taskIds: ['a', 'b', 'c'],
  agentIds: ['x', 'y', 'z'],
  weights: [
    [1e16, 0, 0],
    [0, 1, 0],
    [0, 0, -1e16],
  ],
  ineligible: Array.from({ length: 3 }, () => Array<boolean>(3).fill(false)),
  couplings: new Map([
    [couplingKey(0, 4, 9), 0.25],
    [couplingKey(4, 8, 9), 0.5],
  ]),
  penaltyOneHot: 10,
  penaltyCapacity: 10,
};
test('exact applied partial welfare preserves signed cancellation and only included pair terms', () => {
  assert.equal(score(p, [0, 1, 2]), exactBinary64Units(1.75));
  assert.equal(score(p, [0, 1, 2]), exactQpuWelfareModel(p).score([0, 1, 2]));
  assert.equal(score(p, [0, -1, 2]), 0n);
  assert.equal(score(p, [-1, 1, -1]), exactBinary64Units(1));
  assert.equal(score(p, [-1, -1, -1]), 0n);
  assert.throws(() => score(p, [0, 0, -1]), /Invalid/);
});
