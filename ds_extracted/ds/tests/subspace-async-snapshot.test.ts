import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  annealSolveSubspace,
  annealSolveSubspaceAsync,
  buildSubspaceModel,
  serialAnnealEvolve,
  serialAnnealEvolveAsync,
} from '../src/core/subspace-optimizer.js';
import type { AssignmentProblem, QuantumSolverOptions } from '../src/core/quantum-optimizer.js';
function fixture(): AssignmentProblem {
  return {
    taskIds: ['t'],
    agentIds: ['x', 'y', 'z'],
    weights: [[1, 2, 4]],
    ineligible: [[false, false, false]],
    couplings: new Map(),
    penaltyOneHot: 1,
    penaltyCapacity: 1,
  };
}
test('an async solve freezes the exact basis and welfare before yielding, including certificate identity', async () => {
  for (const objectivePrecision of ['legacy-binary64', 'exact-centered'] as const) {
    const m = buildSubspaceModel(fixture(), { objectivePrecision })!;
    const options: QuantumSolverOptions = {
      anneal: { tau: 1, steps: 128, maxTrotterOperatorError: 0.1 },
      seed: 5,
      select: 'argmax-valid',
    };
    const expected = annealSolveSubspace(m, options);
    const pending = annealSolveSubspaceAsync(m, options);
    // The first await in the public API returns control even if its Worker
    // path is unavailable. Change the caller's original model immediately.
    m.energies.fill(999);
    m.assignmentAt.fill(0);
    m.problem.weights[0]!.fill(-100);
    m.mixers[0]!.order.fill(0);
    if (m.exactCenteredCost) {
      m.exactCenteredCost.normalized.fill(1);
      m.exactCenteredCost.rank.fill(0);
    }
    assert.deepEqual(await pending, expected);
  }
});
test('direct serial async evolution snapshots the caller fiber buffers across actual cooperative yields', async () => {
  const m = buildSubspaceModel(fixture())!,
    steps = 5000;
  const expected = serialAnnealEvolve(m, m.energies, 1, steps);
  const pending = serialAnnealEvolveAsync(m, m.energies, 1, steps);
  m.mixers[0]!.order.fill(0);
  assert.deepEqual(await pending, expected);
});
