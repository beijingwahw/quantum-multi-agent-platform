import assert from 'node:assert/strict';
import { it } from 'node:test';
import { estimateMagicProxy } from '../src/index.js';
it('reports a bounded measurement proxy and labels sparse budgets', () => {
  const x = estimateMagicProxy([0.1, 0.3, 0.2, 0.4, 0.2, 0.3, 0.1, 0.2], 64);
  assert.equal(x.status, 'estimate');
  assert.equal(x.measuredPaulis, 8);
  assert.ok(x.standardError > 0);
  assert.equal(estimateMagicProxy([0.1, 0.2], 64).status, 'insufficient-budget');
});
it('rejects values that cannot be Pauli expectation magnitudes', () => {
  assert.throws(() => estimateMagicProxy([1.1], 1), /Expectations/);
  assert.throws(() => estimateMagicProxy([], 1), /Expectations/);
});
