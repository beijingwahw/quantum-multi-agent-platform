import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  diagnoseMixerReachability,
  planLocalGroverPartitions,
} from '../src/core/mixer-diagnostics.js';

describe('constrained mixer diagnostics', () => {
  it('distinguishes feasible connectivity from the linear orbit', () => {
    const result = diagnoseMixerReachability(
      {
        dimension: 4,
        edges: [
          [0, 1],
          [1, 2],
          [2, 3],
        ],
      },
      0,
    );
    assert.equal(result.connectedComponents, 1);
    assert.equal(result.reachableStates, 4);
    assert.ok(result.orbitDimension >= 2);
  });
  it('reports disconnected feasible sectors', () => {
    const result = diagnoseMixerReachability(
      {
        dimension: 5,
        edges: [
          [0, 1],
          [3, 4],
        ],
      },
      [0, 3],
    );
    assert.equal(result.connectedComponents, 3);
    assert.equal(result.reachableStates, 4);
  });
  it('plans local Grover partitions and exposes depth tradeoff', () => {
    const plan = planLocalGroverPartitions(10, 3);
    assert.deepEqual(plan.partitions, [[0, 1, 2], [3, 4, 5], [6, 7, 8], [9]]);
    assert.equal(plan.partitionCount, 4);
    assert.equal(plan.estimatedLocalPhaseDepth, 3);
  });
});
