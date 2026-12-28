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

it('deduplicates support and undirected edges before reporting reachability', () => {
  const result = diagnoseMixerReachability(
    {
      dimension: 2,
      edges: [
        [0, 1],
        [1, 0],
      ],
    },
    [0, 0],
  );
  assert.equal(result.edgeCount, 1);
  assert.equal(result.reachableStates, 2);
  assert.equal(result.initialSupport, 1);
  assert.equal(result.orbitDimension, 2);
});

it('preserves the eigenvector orbit on dense graphs without raw-power overflow', () => {
  const dimension = 180;
  const edges: Array<readonly [number, number]> = [];
  for (let a = 0; a < dimension; a++) for (let b = a + 1; b < dimension; b++) edges.push([a, b]);
  const uniform = diagnoseMixerReachability(
    { dimension, edges },
    Array.from({ length: dimension }, (_, i) => i),
  );
  assert.equal(uniform.reachableStates, dimension);
  assert.equal(uniform.orbitDimension, 1);
  assert.equal(diagnoseMixerReachability({ dimension, edges }, 0).orbitDimension, 2);
  assert.equal(
    diagnoseMixerReachability(
      { dimension: 8, edges: Array.from({ length: 7 }, (_, i) => [i, i + 1] as const) },
      0,
    ).orbitDimension,
    8,
  );
});
