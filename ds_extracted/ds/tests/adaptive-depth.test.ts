import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { runAdaptiveDepth, transferLayerAngles } from '../src/core/adaptive-depth.js';

describe('adaptive depth QAOA controller', () => {
  it('transfers layer angles without changing existing layers', () => {
    assert.deepEqual(transferLayerAngles([1, 2, 3, 4], 2), [1, 2, 2, 3, 4, 4]);
  });
  it('stops after convergence and retains the best layer', () => {
    const result = runAdaptiveDepth({ maxLayers: 6, patience: 2 }, (layers, initialAngles) => ({
      score: layers === 2 ? 1 : 0.999999999,
      angles: Array.from({ length: layers * 2 }, (_, i) => initialAngles?.[i] ?? i),
      orbitDimension: 3,
      resources: { twoQubitGates: layers * 4, depth: layers * 2 },
    }));
    assert.equal(result.best.layers, 2);
    assert.equal(result.stopReason, 'converged');
    assert.ok(result.trace.length < 6);
  });
  it('honors the two-qubit resource budget', () => {
    const result = runAdaptiveDepth({ maxLayers: 5, maxTwoQubitGates: 6 }, (layers) => ({
      score: layers,
      angles: Array(layers * 2).fill(0),
      orbitDimension: layers,
      resources: { twoQubitGates: layers * 4, depth: layers },
    }));
    assert.equal(result.stopReason, 'resource-budget');
    assert.equal(result.trace.at(-1)?.layers, 2);
  });
});
