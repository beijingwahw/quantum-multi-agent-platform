import { test } from 'node:test';
import assert from 'node:assert/strict';
import { optimizeIqpOrthogonalGibbs } from '../src/research/iqp-orthogonal-gibbs.js';
const zero = { rx: 0, ry: 0, rz: 0 };
const base = {
  qubits: 2,
  beta: 1,
  before: [zero, zero],
  after: [zero, zero],
  iqp: [],
  zz: [{ left: 0, right: 1, coefficient: 1 }],
  xCoefficients: [0, 0],
};
test('identity basis recovers exact classical Ising Gibbs probabilities and free energy', () => {
  const r = optimizeIqpOrthogonalGibbs({
    ...base,
    candidateProbabilities: [0.25, 0.25, 0.25, 0.25],
  });
  assert.deepEqual(r.basisEnergies, [1, -1, -1, 1]);
  assert.ok(Math.abs(r.optimalFreeEnergy + Math.log(2 * Math.exp(-1) + 2 * Math.E)) < 1e-12);
  assert.ok(
    Math.abs(r.candidate!.freeEnergy - r.optimalFreeEnergy - r.candidate!.klExcess) < 1e-12,
  );
});
test('basis choice can create a strict free-energy gap even with optimal ensemble probabilities', () => {
  const rotated = optimizeIqpOrthogonalGibbs({
    ...base,
    before: [
      { ...zero, ry: Math.PI / 2 },
      { ...zero, ry: Math.PI / 2 },
    ],
  });
  const ideal = optimizeIqpOrthogonalGibbs(base);
  assert.ok(rotated.basisEnergies.every((x) => Math.abs(x) < 1e-12));
  assert.ok(rotated.optimalFreeEnergy > ideal.optimalFreeEnergy);
});
test('single-qubit rotation and transverse-field energy use the intended signs', () => {
  const r = optimizeIqpOrthogonalGibbs({
    qubits: 1,
    beta: 2,
    before: [{ ...zero, ry: Math.PI / 2 }],
    after: [zero],
    iqp: [],
    zz: [],
    xCoefficients: [-1],
  });
  assert.ok(Math.abs(r.basisEnergies[0]! + 1) < 1e-12);
  assert.ok(Math.abs(r.basisEnergies[1]! - 1) < 1e-12);
});
test('bounded probabilities and duplicate coupling support refuse malformed inputs', () => {
  assert.throws(() => optimizeIqpOrthogonalGibbs({ ...base, beta: 0 }), /model/);
  assert.throws(
    () => optimizeIqpOrthogonalGibbs({ ...base, candidateProbabilities: [1, 1, 0, 0] }),
    /probability/,
  );
  assert.throws(
    () =>
      optimizeIqpOrthogonalGibbs({
        ...base,
        iqp: [
          { left: 0, right: 1, angle: 1 },
          { left: 1, right: 0, angle: 2 },
        ],
      }),
    /model|Duplicate/,
  );
});
test('alternating one-angle optimization reaches the exact single-qubit Gibbs basis from a non-flat warm start', async () => {
  const { optimizeIqpGibbsCoordinates } = await import('../src/research/iqp-orthogonal-gibbs.js');
  const initial = {
    qubits: 1,
    beta: 2,
    before: [{ ...zero, ry: 0.2 }],
    after: [zero],
    iqp: [],
    zz: [],
    xCoefficients: [-1],
  };
  const result = optimizeIqpGibbsCoordinates({
    initial,
    coordinates: [{ side: 'before', qubit: 0, axis: 'ry' }],
    maxSweeps: 2,
    maxEvaluations: 9,
  });
  assert.ok(result.finalFreeEnergy < result.initialFreeEnergy);
  assert.ok(Math.abs(result.finalFreeEnergy + Math.log(2 * Math.cosh(2)) / 2) < 1e-12);
  assert.ok(result.history.every((x, i) => i === 0 || x < result.history[i - 1]!));
  assert.equal(result.evaluations, 9);
  const capped = optimizeIqpGibbsCoordinates({
    initial,
    coordinates: [{ side: 'before', qubit: 0, axis: 'ry' }],
    maxSweeps: 2,
    maxEvaluations: 4,
  });
  assert.equal(capped.evaluations, 1);
  assert.equal(capped.budgetExhausted, true);
});
test('flat symmetric warm start remains a measured limitation, not a claimed global optimizer', async () => {
  const { optimizeIqpGibbsCoordinates } = await import('../src/research/iqp-orthogonal-gibbs.js');
  const initial = {
    qubits: 1,
    beta: 2,
    before: [zero],
    after: [zero],
    iqp: [],
    zz: [],
    xCoefficients: [-1],
  };
  const result = optimizeIqpGibbsCoordinates({
    initial,
    coordinates: [{ side: 'before', qubit: 0, axis: 'ry' }],
    maxSweeps: 2,
    maxEvaluations: 9,
  });
  // At uniform p every basis has the same frozen energy; the free-energy
  // gate may still escape through a chosen tied angle, but must not claim a
  // guaranteed nonflat gradient. Here the trial at pi is unchanged.
  assert.equal(result.accepted, 0);
  assert.equal(result.initialFreeEnergy, result.finalFreeEnergy);
});
