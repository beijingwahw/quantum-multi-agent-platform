import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { transferLayerAngles } from '../src/core/adaptive-depth.js';
import {
  couplingKey,
  defaultPenalties,
  qaoaSolve,
  type AssignmentProblem,
} from '../src/core/quantum-optimizer.js';
import { buildSubspaceModel, qaoaSolveSubspace } from '../src/core/subspace-optimizer.js';
import { optimizeAnglesByCoordinateDescent } from '../src/core/solver-common.js';
import { mulberry32 } from '../src/utils/rng.js';

function problem(): AssignmentProblem {
  const p: AssignmentProblem = {
    taskIds: ['t0', 't1'],
    agentIds: ['a0', 'a1', 'a2'],
    weights: [
      [0.8, 0.4, 0.1],
      [0.1, 0.7, 0.46],
    ],
    ineligible: [
      [false, false, false],
      [false, false, false],
    ],
    couplings: new Map([[couplingKey(0, 4, 6), 0.3]]),
    penaltyOneHot: 0,
    penaltyCapacity: 0,
  };
  const penalties = defaultPenalties(p);
  p.penaltyOneHot = penalties.oneHot;
  p.penaltyCapacity = penalties.capacity;
  return p;
}

describe('explicit QAOA layer initialization', () => {
  it('uses the exact supplied first restart without adding an objective evaluation on a flat landscape', () => {
    const seed = Object.freeze([0.7, 0.4]);
    const visited: number[][] = [];
    const seeded = optimizeAnglesByCoordinateDescent(
      (angles) => {
        visited.push([...angles]);
        return 1;
      },
      1,
      1,
      mulberry32(1),
      { initialLayerAngles: seed },
    );
    const cold = optimizeAnglesByCoordinateDescent(() => 1, 1, 1, mulberry32(1));
    assert.deepEqual(visited[0], seed);
    assert.deepEqual(seeded.angles, seed);
    assert.equal(seeded.evaluations, cold.evaluations);
  });

  for (const engine of ['full', 'subspace'] as const) {
    it(`retains the same-problem parent objective after depth transfer in the ${engine} engine`, () => {
      const p = problem();
      const model = buildSubspaceModel(p)!;
      assert.ok(model);
      const solve = (opts: Parameters<typeof qaoaSolve>[1]) =>
        engine === 'full' ? qaoaSolve(p, opts) : qaoaSolveSubspace(model, opts);
      const parent = solve({ layers: 1, restarts: 1, seed: 7 });
      const initialLayerAngles = Object.freeze(
        transferLayerAngles(parent.angles!, 1, 'identity-append'),
      );
      const child = solve({ layers: 2, restarts: 1, seed: 7, initialLayerAngles });
      assert.equal(child.layers, 2);
      assert.ok(
        child.expectation <= parent.expectation + 1e-10,
        `${child.expectation} > ${parent.expectation}`,
      );
      const multi = solve({
        layers: 2,
        restarts: 1,
        seed: 7,
        initialLayerAngles,
        angleMode: 'multi',
      });
      assert.ok(multi.expectation <= child.expectation + 1e-10);
      assert.deepEqual(initialLayerAngles, [parent.angles![0], 0, parent.angles![1], 0]);
    });
  }

  it('rejects wrong-size, sparse, nonfinite, and out-of-domain seeds in both public solvers', () => {
    const p = problem();
    const model = buildSubspaceModel(p)!;
    for (const initialLayerAngles of [
      [0],
      Array(2),
      [NaN, 0],
      [1, Infinity],
      [-1, 0],
      [Math.PI + 0.1, 0],
      [1, Math.PI],
      null as never,
    ]) {
      const opts = { layers: 1, initialLayerAngles };
      assert.throws(() => qaoaSolve(p, opts), /initialLayerAngles/);
      assert.throws(() => qaoaSolveSubspace(model, opts), /initialLayerAngles/);
    }
    assert.throws(
      () =>
        optimizeAnglesByCoordinateDescent(() => 0, 1, 1, mulberry32(1), {
          initialLayerAngles: Array(2),
        }),
      /initialLayerAngles/,
    );
  });
});
