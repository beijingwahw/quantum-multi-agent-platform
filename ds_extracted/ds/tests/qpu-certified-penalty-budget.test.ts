import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareCertifiedQpuPenaltyAdmission as prepare } from '../src/core/qpu/certified-penalty-admission.js';
import type { AssignmentProblem } from '../src/core/quantum-optimizer.js';
const p: AssignmentProblem = {
  taskIds: ['t'],
  agentIds: ['a', 'b'],
  weights: [[2, 3]],
  ineligible: [[false, false]],
  couplings: new Map(),
  penaltyOneHot: 10,
  penaltyCapacity: 10,
};
const policy = {
  additiveTolerance: 0.1,
  maxIntegerPenalty: 20,
  maxStates: 16,
  maxCompiledVerifications: 8,
};
function clock(ticks: readonly number[]) {
  let i = 0;
  return () => ticks[Math.min(i++, ticks.length - 1)]!;
}
test('host certification and backend bridge share the original monotonic budget with conservative rounding', () => {
  const result = prepare(p, policy, 100, clock([0, 12.4]));
  assert.equal(result.remainingBridgeBudgetMs, 87);
  assert.equal(result.evidence.hostPreparationElapsedMs, 12.4);
  assert.equal(result.evidence.originalAssignmentBudgetMs, 100);
  assert.equal(result.evidence.remainingBridgeBudgetMs, 87);
  assert.equal(result.evidence.isingAllFeasibleMinimizersHardOptimal, true);
  assert.equal(p.penaltyOneHot, 10);
});
test('expiration and backwards monotonic clocks withhold a prepared backend submission', () => {
  assert.throws(() => prepare(p, policy, 10, clock([0, 10.01])), /timed out/);
  assert.throws(() => prepare(p, policy, 10, clock([10, 9])), /invalid monotonic clock/);
  const unbounded = prepare(p, policy, undefined, clock([0, 2]));
  assert.equal(unbounded.remainingBridgeBudgetMs, undefined);
  assert.equal(unbounded.evidence.hostPreparationElapsedMs, 2);
  assert.equal(unbounded.evidence.originalAssignmentBudgetMs, undefined);
});

test('host input snapshot time is charged before any proof or backend submission', () => {
  let fakeNow = 0;
  const input = structuredClone(p);
  Object.defineProperty(input, 'weights', {
    enumerable: true,
    get: () => {
      fakeNow = 12;
      return p.weights;
    },
  });
  assert.throws(() => prepare(input, policy, 10, () => fakeNow), /timed out/);
});
