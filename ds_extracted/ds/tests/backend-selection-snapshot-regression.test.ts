import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NoiseAwareBackendSelector } from '../src/core/qpu/noise-aware-backend-selector.js';
test('one Thompson decision scores every arm against the same admitted posterior snapshot', () => {
  const selector = new NoiseAwareBackendSelector([{ name: 'a' }, { name: 'b' }]);
  let reentered = false;
  const result = selector.selectNext(() => {
    if (!reentered) {
      reentered = true;
      for (let i = 0; i < 10; i++) selector.record('b', true);
    }
    return 0.5;
  });
  assert.equal(result.backend, 'a');
  assert.equal(result.scores[0]!.score, result.scores[1]!.score);
  assert.equal(selector.posteriorOf('b').trials, 10);
  assert.equal(result.posteriorSnapshot?.find((a) => a.name === 'b')?.trials, 0);
  assert.equal(selector.selectNext(undefined, 'greedy').backend, 'b');
});
