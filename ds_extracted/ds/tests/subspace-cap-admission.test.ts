import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSubspaceModel } from '../src/core/subspace-optimizer.js';
import type { AssignmentProblem } from '../src/core/quantum-optimizer.js';
const p: AssignmentProblem = {
  taskIds: ['t'],
  agentIds: ['a', 'b'],
  weights: [[1, 2]],
  ineligible: [[false, false]],
  couplings: new Map(),
  penaltyOneHot: 3,
  penaltyCapacity: 3,
};
test('invalid NaN, fractional or infinite dimension cap fails closed instead of admitting malformed basis arrays', () => {
  for (const dimensionCap of [NaN, Infinity, 1.5, -1, 0, Number.MAX_VALUE])
    assert.equal(buildSubspaceModel(p, { dimensionCap }), null);
  assert.equal(buildSubspaceModel(p, { dimensionCap: 1 }), null);
  assert.equal(buildSubspaceModel(p, { dimensionCap: 2 })?.dimension, 2);
});
test('larger caller cap cannot bypass the supported dimension bound; memory budget remains binding', () => {
  assert.equal(buildSubspaceModel(p, { dimensionCap: Number.MAX_SAFE_INTEGER })?.dimension, 2);
  assert.equal(
    buildSubspaceModel(p, { dimensionCap: Number.MAX_SAFE_INTEGER, memoryBudgetBytes: 1 }),
    null,
  );
  assert.equal(buildSubspaceModel(p, { dimensionCap: 2, memoryBudgetBytes: NaN }), null);
});
