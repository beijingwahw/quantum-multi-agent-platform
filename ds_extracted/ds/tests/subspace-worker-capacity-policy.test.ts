import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideWorkerCount } from '../src/core/subspace-parallel.js';
test('both auto worker paths preserve bounded scale policy using available process parallelism', () => {
  assert.equal(decideWorkerCount(1000, 1), 2);
  assert.equal(decideWorkerCount(1000, 2), 2);
  assert.equal(decideWorkerCount(1000, 9), 8);
  assert.equal(decideWorkerCount(1000, 64), 16);
  assert.equal(decideWorkerCount(3, 64), 3);
});
