import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSubspaceModel,
  qaoaSolveSubspace,
  annealSolveSubspace,
  annealSolveSubspaceAsync,
} from '../src/core/subspace-optimizer.js';
import type { AssignmentProblem } from '../src/core/quantum-optimizer.js';
import { exactBinary64Units } from '../src/utils/exact-binary64.js';
const p: AssignmentProblem = {
  taskIds: ['t0', 't1'],
  agentIds: ['a', 'b'],
  weights: [
    [1e16, 1e16],
    [1, 0],
  ],
  ineligible: [
    [false, false],
    [false, false],
  ],
  couplings: new Map(),
  penaltyOneHot: 1,
  penaltyCapacity: 1,
};
test('exact centered basis preserves a nonzero phase gap hidden by both rounded energies', () => {
  const legacy = buildSubspaceModel(p)!;
  assert.equal(legacy.energies[0], legacy.energies[1]);
  const m = buildSubspaceModel(p, { objectivePrecision: 'exact-centered' })!;
  assert.deepEqual(Array.from(m.exactCenteredCost!.normalized), [1, 0]);
  assert.deepEqual(Array.from(m.exactCenteredCost!.rank), [1, 0]);
  assert.equal(m.exactCenteredCost!.phaseResolutionCollisions, 0);
  assert.equal(
    m.exactCenteredCost!.maximumEnergyUnits - m.exactCenteredCost!.minimumEnergyUnits,
    exactBinary64Units(1),
  );
  const q = qaoaSolveSubspace(m, { layers: 1, shots: 128, seed: 4, select: 'shots-best' });
  assert.deepEqual(q.assignment, [1, 0]);
  assert.equal(
    q.exactObjectiveEvidence?.selectedWelfareUnits,
    q.exactObjectiveEvidence?.optimalWelfareUnits,
  );
});
test('exact ranking is preserved in sync and async annealing, with explicit bounded work', async () => {
  const m = buildSubspaceModel(p, { objectivePrecision: 'exact-centered' })!;
  const opts = {
    anneal: { tau: 2, steps: 10 },
    shots: 128,
    seed: 4,
    select: 'shots-best' as const,
  };
  const a = annealSolveSubspace(m, opts),
    b = await annealSolveSubspaceAsync(m, opts);
  assert.deepEqual(a.assignment, [1, 0]);
  assert.deepEqual(b.assignment, a.assignment);
  assert.deepEqual(a.exactObjectiveEvidence, b.exactObjectiveEvidence);
  assert.throws(
    () => buildSubspaceModel(p, { objectivePrecision: 'exact-centered', maxExactCostWork: 1 }),
    /work/,
  );
});

test('near-degenerate normalized phase collision remains explicit while exact rank distinguishes states', () => {
  const p: AssignmentProblem = {
    taskIds: ['t'],
    agentIds: ['a', 'b', 'c'],
    weights: [[1e16, 0, -Number.MIN_VALUE]],
    ineligible: [[false, false, false]],
    couplings: new Map(),
    penaltyOneHot: 1,
    penaltyCapacity: 1,
  };
  const m = buildSubspaceModel(p, { objectivePrecision: 'exact-centered' })!;
  assert.equal(m.exactCenteredCost?.phaseResolutionCollisions, 1);
  assert.deepEqual(Array.from(m.exactCenteredCost.rank), [0, 1, 2]);
  const single = buildSubspaceModel(
    { ...p, agentIds: ['a'], weights: [[5]], ineligible: [[false]] },
    { objectivePrecision: 'exact-centered' },
  )!;
  const a = annealSolveSubspace(single, { anneal: { tau: 1, steps: 1 }, shots: 4 });
  assert.equal(a.welfare, 5);
  assert.equal(a.expectation, -5);
});
