import assert from 'node:assert/strict';
import { test } from 'node:test';
import { solveAssignmentOnBackend } from '../src/core/qpu/solve.js';
import { crossBackendConsensus } from '../src/core/qpu/cross-backend-consensus.js';
import { defaultPenalties, type AssignmentProblem } from '../src/core/quantum-optimizer.js';
import type { QuantumBackend, QpuSampleSet } from '../src/core/qpu/quantum-backend.js';
function problem(): AssignmentProblem {
  const p: AssignmentProblem = {
    taskIds: ['t'],
    agentIds: ['a', 'b'],
    weights: [[0, -1]],
    ineligible: [[false, false]],
    couplings: new Map(),
    penaltyOneHot: 0,
    penaltyCapacity: 0,
  };
  const pen = defaultPenalties(p);
  p.penaltyOneHot = pen.oneHot;
  p.penaltyCapacity = pen.capacity;
  return p;
}
const samples = (spins: number[][], occurrences: number[]): QpuSampleSet => ({
  spins,
  occurrences,
  energies: [],
  solver: 'synthetic',
  realHardware: false,
});
const backend = (set: QpuSampleSet): QuantumBackend => ({
  name: 'synthetic',
  realHardware: false,
  isAvailable: () => true,
  solveIsing: () => Promise.resolve(set),
});
test('malformed spin alphabet is quarantined in both solver and consensus, not decoded as +1', async () => {
  const set = samples(
    [
      [-1, 0],
      [1, -1],
    ],
    [10, 1],
  );
  const result = await solveAssignmentOnBackend(problem(), backend(set));
  assert.deepEqual(result.assignment, [1]);
  assert.equal(result.invalidSamples, 10);
  assert.equal(result.totalReads, 11);
  assert.equal(result.sampleFrequency, 1 / 11);
  assert.equal(result.optimality?.optimal, 0);
  assert.equal(result.optimality?.achieved, -1);
  assert.equal(result.optimality?.ratio, 0);
  const report = crossBackendConsensus(problem(), [{ backend: 'synthetic', samples: set }]);
  assert.deepEqual(report.assignment, [1]);
  assert.equal(report.perBackend[0]!.invalidOccurrences, 10);
});
test('counts cannot fabricate frequency above one; malformed totals are rejected by name', async () => {
  for (const set of [
    samples([[-1, 1]], [3, -2]),
    samples([[-1, 1]], [1.5]),
    samples([[-1, 1]], [-1]),
    samples([[-1, 1]], [0]),
    samples(
      [
        [-1, 1],
        [1, -1],
      ],
      [Number.MAX_SAFE_INTEGER, 1],
    ),
  ])
    await assert.rejects(solveAssignmentOnBackend(problem(), backend(set)), /occurrence|counts/);
});
test('zero-count rows never create high-welfare candidates', async () => {
  const result = await solveAssignmentOnBackend(
    problem(),
    backend(
      samples(
        [
          [-1, 1],
          [1, -1],
        ],
        [0, 1],
      ),
    ),
  );
  assert.deepEqual(result.assignment, [1]);
  assert.equal(result.sampleFrequency, 1);
  assert.equal(result.optimality?.ratio, 0);
});
test('declared sample origin cannot contradict the backend', async () => {
  await assert.rejects(
    solveAssignmentOnBackend(
      problem(),
      backend({ ...samples([[-1, 1]], [1]), realHardware: true }),
    ),
    /origin/,
  );
});

test('negative optimum retains a meaningful exact-match comparison', async () => {
  const p = problem();
  p.weights = [[-2, -3]];
  const optimal = await solveAssignmentOnBackend(p, backend(samples([[-1, 1]], [1])));
  const lower = await solveAssignmentOnBackend(p, backend(samples([[1, -1]], [1])));
  assert.deepEqual(optimal.optimality, { achieved: -2, optimal: -2, ratio: 1 });
  assert.deepEqual(lower.optimality, { achieved: -3, optimal: -2, ratio: 0 });
});
