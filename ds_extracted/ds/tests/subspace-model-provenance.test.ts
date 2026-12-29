import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSubspaceModel,
  qaoaSolveSubspace,
  annealSolveSubspace,
  annealSolveSubspaceAsync,
} from '../src/core/subspace-optimizer.js';
import type { AssignmentProblem, QuantumSolverOptions } from '../src/core/quantum-optimizer.js';
function problem(): AssignmentProblem {
  return {
    taskIds: ['t'],
    agentIds: ['a', 'b'],
    weights: [[1, 50]],
    ineligible: [[false, false]],
    couplings: new Map(),
    penaltyOneHot: 1,
    penaltyCapacity: 1,
  };
}
const opts: QuantumSolverOptions = {
  anneal: { tau: 2, steps: 30 },
  seed: 4,
  select: 'argmax-valid',
};
test('a built legacy subspace owns the original problem as well as its enumerated energies', () => {
  const p = problem(),
    m = buildSubspaceModel(p)!;
  const expected = annealSolveSubspace(m, opts);
  p.weights[0]!.fill(-10);
  p.taskIds[0] = 'different';
  assert.deepEqual(annealSolveSubspace(m, opts), expected);
  assert.equal(m.problem.taskIds[0], 't');
});
test('optimization evidence refuses modifications of the canonical basis, spectrum, mixer or optimum', async () => {
  for (const mutate of [
    (m: NonNullable<ReturnType<typeof buildSubspaceModel>>) => m.assignmentAt.fill(0),
    (m: NonNullable<ReturnType<typeof buildSubspaceModel>>) => m.energies.fill(-500),
    (m: NonNullable<ReturnType<typeof buildSubspaceModel>>) => {
      m.optimalWelfare = 1;
    },
    (m: NonNullable<ReturnType<typeof buildSubspaceModel>>) => m.problem.weights[0]!.fill(4),
    (m: NonNullable<ReturnType<typeof buildSubspaceModel>>) => m.mixers[0]!.runs.fill(0),
  ]) {
    const m = buildSubspaceModel(problem())!;
    mutate(m);
    assert.throws(() => qaoaSolveSubspace(m, opts), /model provenance/i);
    assert.throws(() => annealSolveSubspace(m, opts), /model provenance/i);
    await assert.rejects(annealSolveSubspaceAsync(m, opts), /model provenance/i);
  }
});
test('a detached or forged exact rank cannot be admitted as optimized evidence; canonical clone can replay', () => {
  const m = buildSubspaceModel(problem(), { objectivePrecision: 'exact-centered' })!;
  const clone = structuredClone(m);
  assert.deepEqual(annealSolveSubspace(m, opts), annealSolveSubspace(clone, opts));
  m.exactCenteredCost!.rank.fill(0);
  assert.throws(() => annealSolveSubspace(m, opts), /model provenance/i);
  const detached = buildSubspaceModel(problem(), { objectivePrecision: 'exact-centered' })!;
  const buffer = detached.exactCenteredCost!.rank.buffer;
  assert.ok(buffer instanceof ArrayBuffer);
  structuredClone(buffer, { transfer: [buffer] });
  assert.throws(() => annealSolveSubspace(detached, opts), /model provenance/i);
  clone.optimalWelfare = 1000;
  assert.throws(() => annealSolveSubspace(clone, opts), /model provenance/i);
});

test('finite primitive coefficients do not admit an overflowing legacy welfare table', () => {
  const max = Number.MAX_VALUE;
  const p: AssignmentProblem = {
    taskIds: ['t1', 't2', 't3'],
    agentIds: ['a1', 'a2', 'a3'],
    weights: [
      [max, max, max],
      [max, max, max],
      [-max, -max, -max],
    ],
    ineligible: [
      [false, false, false],
      [false, false, false],
      [false, false, false],
    ],
    couplings: new Map(),
    penaltyOneHot: 1,
    penaltyCapacity: 1,
  };
  assert.throws(() => buildSubspaceModel(p), /welfare.*overflow/i);
  const exact = buildSubspaceModel(p, { objectivePrecision: 'exact-centered' })!;
  assert.equal(exact.optimalWelfare, max);
  assert.equal(annealSolveSubspace(exact, opts).welfare, max);
});
