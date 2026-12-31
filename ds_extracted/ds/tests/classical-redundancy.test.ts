import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certifyBinaryLinearRedundancy } from '../src/research/classical-redundancy.js';
test('known small exact binary linear redundancy witnesses', () => {
  for (const [dimension, distance, redundancy] of [
    [1, 5, 4],
    [2, 3, 3],
    [3, 3, 3],
    [4, 3, 3],
    [4, 4, 4],
  ]) {
    const a = certifyBinaryLinearRedundancy({
      dimension: dimension!,
      distance: distance!,
      maxRedundancy: 12,
      maxWork: 20000000,
    });
    assert.equal(a.exactMinimumRedundancy, redundancy);
    assert.ok(a.verifiedDistance! >= distance!);
  }
});
test('bounded search distinguishes proven infeasible sizes and budget exhaustion', () => {
  const a = certifyBinaryLinearRedundancy({
    dimension: 5,
    distance: 4,
    maxRedundancy: 8,
    maxWork: 20000000,
  });
  assert.equal(a.exactMinimumRedundancy, 5);
  assert.equal(a.baselineRedundancyLower, 4);
  assert.equal(a.attempted[0]!.status, 'infeasible');
  const b = certifyBinaryLinearRedundancy({
    dimension: 5,
    distance: 4,
    maxRedundancy: 8,
    maxWork: 1,
  });
  assert.equal(b.status, 'budget-exhausted');
  assert.equal(b.exactMinimumRedundancy, null);
  assert.equal(b.redundancyLower, b.baselineRedundancyLower);
});
