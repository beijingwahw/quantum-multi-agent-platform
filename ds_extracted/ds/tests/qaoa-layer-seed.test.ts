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
import {
  optimizeAnglesByCoordinateDescent,
  optimizeAnglesByCoordinateDescentSeeded,
} from '../src/core/solver-common.js';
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

it('hard-caps both descent loops without discarding an accepted final probe', () => {
  for (const seeded of [false, true]) {
    for (const limit of [1, 2, 5, 23]) {
      const values: number[] = [];
      const evaluate = (angles: number[]) => {
        assert.ok(angles.every(Number.isFinite));
        // Every new call improves well beyond the numerical tolerance.
        const value = -values.length;
        values.push(value);
        return value;
      };
      const options = { maxEvaluations: limit, initialLayerAngles: [0.2, 0.3] };
      const result = seeded
        ? optimizeAnglesByCoordinateDescentSeeded(
            evaluate,
            2,
            [Math.PI, Math.PI / 2],
            3,
            mulberry32(1),
            [0.2, 0.3],
            options,
          )
        : optimizeAnglesByCoordinateDescent(evaluate, 1, 3, mulberry32(1), options);
      assert.equal(values.length, limit);
      assert.equal(result.evaluations, limit);
      assert.equal(result.expectation, Math.min(...values));
      assert.equal(result.angles.length, 2);
    }
  }
});

it('shares one explicit cap across layer and multi mode in both public engines and objectives', () => {
  const p = problem();
  const model = buildSubspaceModel(p)!;
  for (const solve of [
    (opts: Parameters<typeof qaoaSolve>[1]) => qaoaSolve(p, opts),
    (opts: Parameters<typeof qaoaSolve>[1]) => qaoaSolveSubspace(model, opts),
  ]) {
    for (const cvarAlpha of [1, 0.5]) {
      const base = {
        layers: 1,
        restarts: 2,
        seed: 7,
        initialLayerAngles: [0.4, 0.3],
        cvarAlpha,
      } as const;
      const layer = solve({ ...base, maxOptimizationEvaluations: 1 });
      const multi = solve({ ...base, maxOptimizationEvaluations: 1, angleMode: 'multi' });
      assert.equal(layer.evaluations, 1);
      assert.equal(multi.evaluations, 1);
      assert.deepEqual(layer.angles, base.initialLayerAngles);
      assert.ok(Math.abs(layer.expectation - multi.expectation) < 1e-10);
      assert.deepEqual(multi.optimizationBudget, {
        limit: 1,
        layerEvaluations: 1,
        multiEvaluations: 0,
        reachedLimit: true,
      });
      const larger = solve({ ...base, maxOptimizationEvaluations: 12, angleMode: 'multi' });
      assert.ok(larger.evaluations <= 12);
      assert.ok(larger.optimizationBudget);
      assert.equal(
        larger.optimizationBudget.layerEvaluations + larger.optimizationBudget.multiEvaluations,
        larger.evaluations,
      );
      assert.equal(larger.optimizationBudget?.reachedLimit, larger.evaluations === 12);
      assert.ok(Number.isFinite(larger.expectation));
      const uncapped = solve({ ...base, angleMode: 'multi' });
      assert.equal(uncapped.optimizationBudget, undefined);
      const exact = solve({
        ...base,
        angleMode: 'multi',
        maxOptimizationEvaluations: uncapped.evaluations,
      });
      assert.equal(exact.evaluations, uncapped.evaluations);
      assert.equal(exact.expectation, uncapped.expectation);
      assert.deepEqual(exact.angles, uncapped.angles);
      assert.ok(exact.optimizationBudget!.multiEvaluations > 0);
    }
  }
});

it('rejects nonpositive, fractional or unrepresentable optimization caps', () => {
  const p = problem();
  const model = buildSubspaceModel(p)!;
  for (const maxOptimizationEvaluations of [
    0,
    -1,
    NaN,
    Infinity,
    1.5,
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    assert.throws(
      () => qaoaSolve(p, { layers: 1, maxOptimizationEvaluations }),
      /maxOptimizationEvaluations/,
    );
    assert.throws(
      () => qaoaSolveSubspace(model, { layers: 1, maxOptimizationEvaluations }),
      /maxOptimizationEvaluations/,
    );
  }
  assert.throws(
    () => optimizeAnglesByCoordinateDescent(() => 0, 1, 1, mulberry32(1), { maxEvaluations: 0 }),
    /maxEvaluations/,
  );
  assert.throws(
    () =>
      optimizeAnglesByCoordinateDescentSeeded(() => 0, 2, [1, 1], 1, mulberry32(1), [0, 0], {
        maxEvaluations: 0,
      }),
    /maxEvaluations/,
  );
});
