import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SubspaceState,
  serialAnnealEvolve,
  serialAnnealEvolveAsync,
  buildSubspaceModel,
} from '../src/core/subspace-optimizer.js';
import { parallelAnnealEvolve, parallelAnnealEvolveAsync } from '../src/core/subspace-parallel.js';
import type { AssignmentProblem } from '../src/core/quantum-optimizer.js';

const problem: AssignmentProblem = {
  taskIds: ['a'],
  agentIds: ['x', 'y', 'z'],
  weights: [[1, 2, 3]],
  ineligible: [[false, false, false]],
  couplings: new Map(),
  penaltyOneHot: 1,
  penaltyCapacity: 1,
};
const model = buildSubspaceModel(problem)!;
test('public fiber operations reject malformed partitions and nonfinite phase before changing the state', () => {
  const state = new SubspaceState(3);
  state.re.set([1, 0, 0]);
  const original = Array.from(state.re);
  const group = model.mixers[0]!;
  for (const mutation of [
    { ...group, order: Int32Array.from([0, 1, 1]) },
    { ...group, order: Int32Array.from([0, 1, 3]) },
    { ...group, runs: Int32Array.from([0, 2, 1, 3]) },
    { ...group, runs: Int32Array.from([0, 4]) },
    { ...group, runs: Int32Array.from([0]) },
  ]) {
    assert.throws(() => state.applyFiberMixer(mutation, 0.3), /fiber/i);
    assert.throws(() => state.applyFiberLaplacian(mutation, 0.3), /fiber/i);
    assert.deepEqual(Array.from(state.re), original);
    assert.deepEqual(Array.from(state.im), [0, 0, 0]);
  }
  assert.throws(() => state.applyFiberMixer(group, Number.NaN), /phase/i);
  assert.throws(() => state.applyFiberLaplacian(group, Number.MAX_VALUE), /phase/i);
  assert.deepEqual(Array.from(state.re), original);
  state.applyFiberMixer(group, 0.3);
  assert.ok(Math.abs(state.norm() - 1) < 1e-12);
});
test('all direct annealing paths refuse invalid context before exposing a result or serial fallback', async () => {
  const invalid: Array<[Float64Array, number, number]> = [
    [new Float64Array(2), 1, 3],
    [Float64Array.from([0, Infinity, 2]), 1, 3],
    [model.energies, 0, 3],
    [model.energies, 1, 0],
    [model.energies, 1, 1.5],
    [model.energies, Number.MIN_VALUE * 2, 2],
    [Float64Array.from([0, Number.MAX_VALUE, 2]), 4, 2],
  ];
  for (const [energies, tau, steps] of invalid) {
    assert.throws(() => serialAnnealEvolve(model, energies, tau, steps), /anneal|phase|spectrum/i);
    await assert.rejects(
      serialAnnealEvolveAsync(model, energies, tau, steps),
      /anneal|phase|spectrum/i,
    );
    assert.throws(
      () => parallelAnnealEvolve(model, energies, tau, steps),
      /anneal|phase|spectrum/i,
    );
    await assert.rejects(
      parallelAnnealEvolveAsync(model, energies, tau, steps),
      /anneal|phase|spectrum/i,
    );
  }
  const corrupt = {
    ...model,
    mixers: [{ ...model.mixers[0]!, order: Int32Array.from([0, 1, 1]) }],
  };
  assert.throws(() => serialAnnealEvolve(corrupt, model.energies, 1, 3), /fiber/i);
  await assert.rejects(parallelAnnealEvolveAsync(corrupt, model.energies, 1, 3), /fiber/i);
  const sync = serialAnnealEvolve(model, model.energies, 1, 3);
  assert.deepEqual(await serialAnnealEvolveAsync(model, model.energies, 1, 3), sync);
});
