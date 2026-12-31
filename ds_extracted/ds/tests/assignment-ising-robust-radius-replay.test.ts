import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyAssignmentIsingRobustRadius } from '../src/research/assignment-ising-robust-radius.js';
import { verifyAssignmentIsingRobustRadius } from '../src/research/assignment-ising-robust-radius-replay.js';
import type { AssignmentProblem } from '../src/core/quantum-optimizer.js';
const p: AssignmentProblem = {
  taskIds: ['t'],
  agentIds: ['a', 'b'],
  weights: [[0, 0]],
  ineligible: [[false, false]],
  couplings: new Map(),
  penaltyOneHot: 4,
  penaltyCapacity: 0,
};
const r = {
  mode: 'hard-optimality' as const,
  additiveTolerance: 0,
  maxStates: 16,
  maxPairWork: 1000,
};
test('independent direct Ising radius replay verifies strict cover and rejects witness manipulation', () => {
  const result = certifyAssignmentIsingRobustRadius(p, r);
  assert.equal(result.status, 'positive-strict-cover-radius');
  if (result.status !== 'positive-strict-cover-radius') throw new Error('expected positive cover');
  assert.equal(
    verifyAssignmentIsingRobustRadius(p, r, result).status,
    'verified-assignment-Ising-robust-radius',
  );
  assert.equal(
    verifyAssignmentIsingRobustRadius(p, r, {
      ...result,
      witness: { ...result.witness, excludedBits: '01' },
    }).status,
    'proof-mismatch',
  );
  const zero = certifyAssignmentIsingRobustRadius({ ...p, penaltyOneHot: 0 }, r);
  assert.equal(
    verifyAssignmentIsingRobustRadius({ ...p, penaltyOneHot: 0 }, r, zero).status,
    'verified-assignment-Ising-robust-radius',
  );
});
