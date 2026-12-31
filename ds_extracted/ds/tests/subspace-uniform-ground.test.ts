import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certifySubspaceUniformGround } from '../src/research/subspace-uniform-ground.js';
import { buildSubspaceModel } from '../src/core/subspace-optimizer.js';
import type { AssignmentProblem } from '../src/core/quantum-optimizer.js';
function p(ineligible: boolean[][]): AssignmentProblem {
  return {
    taskIds: ineligible.map((_, i) => `t${i}`),
    agentIds: ineligible[0]!.map((_, i) => `a${i}`),
    weights: ineligible.map((r) => r.map(() => 0)),
    ineligible,
    couplings: new Map(),
    penaltyOneHot: 1,
    penaltyCapacity: 1,
  };
}
test('eligible-mask path refutes the uniform ground-state premise with exact residual 2/9', () => {
  const m = buildSubspaceModel(
    p([
      [false, false, true],
      [false, true, false],
    ]),
  )!;
  const c = certifySubspaceUniformGround(m);
  assert.equal(c.dimension, 3);
  assert.equal(c.connectedComponents, 1);
  assert.equal(c.commonAdjacencyUniformEigenstate, false);
  assert.equal(c.adjacencyUniformGroundState, false);
  assert.equal(c.uniqueAdjacencyUniformGroundState, false);
  assert.equal(c.minWeightedDegree, 1);
  assert.equal(c.maxWeightedDegree, 2);
  assert.equal(c.residualSquaredNumerator, '2');
  assert.equal(c.residualSquaredDenominator, '9');
  assert.deepEqual(c.irregularDegreeWitness, [0, 2]);
  assert.equal(c.totalAdjacencyGroundEnergy, null);
  assert.equal(c.laplacianUniformGroundState, true);
  assert.equal(c.laplacianGroundMultiplicity, 1);
  assert.deepEqual(c.laplacianGapLowerBound, { numerator: '2', denominator: '4' });
});
test('regular connected experiment has a unique uniform ground; disconnected regular is degenerate', () => {
  const regular = certifySubspaceUniformGround(
    buildSubspaceModel(
      p([
        [false, false, false],
        [false, false, false],
      ]),
    )!,
  );
  assert.equal(regular.adjacencyUniformGroundState, true);
  assert.equal(regular.commonAdjacencyUniformEigenstate, true);
  assert.equal(regular.uniqueAdjacencyUniformGroundState, true);
  assert.equal(regular.totalAdjacencyGroundEnergy, -2);
  assert.equal(regular.exactSpectralGapCertified, false);
  const disconnected = certifySubspaceUniformGround(
    buildSubspaceModel(
      p([
        [false, false, true],
        [true, false, false],
        [false, true, false],
      ]),
    )!,
  );
  assert.equal(disconnected.connectedComponents, 2);
  assert.equal(disconnected.adjacencyUniformGroundState, true);
  assert.equal(disconnected.uniqueAdjacencyUniformGroundState, false);
  assert.equal(disconnected.totalAdjacencyGroundEnergy, 0);
  assert.equal(disconnected.laplacianGroundMultiplicity, 2);
  assert.equal(disconnected.laplacianGapLowerBound, null);
});
test('malformed compact census and insufficient budget fail closed', () => {
  const m = buildSubspaceModel(
    p([
      [false, false, true],
      [false, true, false],
    ]),
  )!;
  assert.throws(() => certifySubspaceUniformGround(m, 1), /budget/);
  assert.throws(
    () =>
      certifySubspaceUniformGround({
        ...m,
        mixers: [{ ...m.mixers[0]!, runs: new Int32Array([0, 1]) }],
      }),
    /interval/,
  );
  assert.throws(
    () =>
      certifySubspaceUniformGround({
        ...m,
        mixers: [{ ...m.mixers[0]!, order: new Int32Array([0, 0, 2]) }],
      }),
    /permutation/,
  );
});

test('sum adjacency may have uniform ground even if individual clique-group degrees are irregular', () => {
  const m = buildSubspaceModel(p([[false, false, false, false]]))!;
  const order = new Int32Array([0, 1, 2, 3]);
  const c = certifySubspaceUniformGround({
    ...m,
    mixers: [
      { label: 'left', order, runs: new Int32Array([0, 2]) },
      { label: 'right', order, runs: new Int32Array([2, 4]) },
    ],
  });
  assert.equal(c.commonAdjacencyUniformEigenstate, false);
  assert.equal(c.adjacencyUniformGroundState, true);
  assert.equal(c.uniqueAdjacencyUniformGroundState, false);
  assert.equal(c.connectedComponents, 2);
  assert.equal(c.laplacianGroundMultiplicity, 2);
});
