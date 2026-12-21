import assert from 'node:assert/strict';
import { it } from 'node:test';
import { decideHybridRefinement } from '../src/index.js';
const cfg = { minVariance: 1, maxQuantumVariables: 15, fallback: 'classical' as const };
it('only invokes quantum refinement for supported imbalance', () => {
  assert.equal(
    decideHybridRefinement({ loads: [1, 1, 1], quantumVariables: 3, quantumAvailable: true }, cfg)
      .reason,
    'balanced',
  );
  assert.equal(
    decideHybridRefinement({ loads: [0, 4], quantumVariables: 3, quantumAvailable: true }, cfg)
      .reason,
    'imbalanced',
  );
  assert.equal(
    decideHybridRefinement({ loads: [0, 4], quantumVariables: 16, quantumAvailable: true }, cfg)
      .reason,
    'too-large',
  );
  assert.equal(
    decideHybridRefinement({ loads: [0, 4], quantumVariables: 3, quantumAvailable: false }, cfg)
      .reason,
    'unavailable',
  );
});
it('rejects malformed load signals', () =>
  assert.throws(
    () => decideHybridRefinement({ loads: [], quantumVariables: 1, quantumAvailable: true }, cfg),
    /loads/,
  ));
