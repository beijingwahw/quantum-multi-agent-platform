import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  freezeAssignmentQaoaLandscape,
  evaluateSyntheticAssignmentQaoaLandscape,
} from '../src/research/assignment-qaoa-landscape.js';
import { toAssignmentQubo, type AssignmentProblem } from '../src/core/quantum-optimizer.js';

const problem: AssignmentProblem = {
  taskIds: ['t'],
  agentIds: ['a', 'b'],
  weights: [[1, 2]],
  ineligible: [[false, false]],
  couplings: new Map(),
  penaltyOneHot: 5,
  penaltyCapacity: 7,
};
const grid = [
  { id: 'g0', gamma: 0, beta: 0 },
  { id: 'g1', gamma: 0.23, beta: 0.4 },
  { id: 'g2', gamma: -0.31, beta: 0.7 },
  { id: 'g3', gamma: 0.47, beta: -0.6 },
];
const req = {
  problem,
  grid,
  shotsPerPoint: 100000,
  depolarizingWeight: 0.4,
  maxSimulationWork: 100000,
  maxAuditWork: 100000,
};
const value = (x: { numerator: string; denominator: string } | null) =>
  x ? Number(x.numerator) / Number(x.denominator) : NaN;

test('actual assignment QUBO split and Ising coefficients match independent exact cost-layer derivation', () => {
  const r = freezeAssignmentQaoaLandscape(problem, grid, 100000);
  assert.deepEqual(r.plan.objective.linear, [-1, -2]);
  assert.deepEqual(r.plan.penalty.linear, [-5, -5]);
  assert.deepEqual(r.plan.penalty.couplings, [{ i: 0, j: 1, coefficient: 10 }]);
  assert.deepEqual(r.actual.fields4, r.frozen.expectedCostLayer.fields4);
});
test('actual p=1 compiled assignment ideal energy matches independent dense mixer and synthetic global mixture scales span', () => {
  const r = evaluateSyntheticAssignmentQaoaLandscape(req),
    q = toAssignmentQubo(problem);
  const energies = Array.from(
    { length: 4 },
    (_, x) =>
      q.offset +
      q.linear[0]! * ((x >> 0) & 1) +
      q.linear[1]! * ((x >> 1) & 1) +
      (q.quadratic.get(1) ?? 0) * ((x & 1) * ((x >> 1) & 1)),
  );
  for (const [i, g] of grid.entries()) {
    let expected = 0;
    for (let x = 0; x < 4; x++) {
      let re = 0,
        im = 0;
      for (let y = 0; y < 4; y++) {
        const d = Number(Boolean((x ^ y) & 1)) + Number(Boolean((x ^ y) & 2));
        const magnitude = (Math.cos(g.beta) ** (2 - d) * Math.sin(g.beta) ** d) / 2;
        const angle = -g.gamma * energies[y]! - (d * Math.PI) / 2;
        re += magnitude * Math.cos(angle);
        im += magnitude * Math.sin(angle);
      }
      expected += (re * re + im * im) * energies[x]!;
    }
    assert.ok(Math.abs(r.exactEnergy[i]!.energy - expected) < 1e-12);
  }
  for (const x of [
    r.diagnostic.compression.total,
    r.diagnostic.compression.penalty,
    r.diagnostic.compression.objective,
  ])
    assert.ok(Math.abs(value(x) - 0.4) < 5e-4);
  assert.equal(r.diagnostic.bestFeasibleObjective, '-2');
});
test('quantization budget, invalid mixture or fractional integer-only plan fail clearly', () => {
  assert.throws(
    () => evaluateSyntheticAssignmentQaoaLandscape({ ...req, maxSimulationWork: 1 }),
    /work/,
  );
  assert.throws(
    () => evaluateSyntheticAssignmentQaoaLandscape({ ...req, depolarizingWeight: 2 }),
    /Invalid/,
  );
  assert.throws(
    () => freezeAssignmentQaoaLandscape({ ...problem, weights: [[0.1, 2]] }, grid, 100000),
    /integer/,
  );
});

test('independent readout flips compress linear welfare and quadratic violation by different amounts', () => {
  const r = evaluateSyntheticAssignmentQaoaLandscape({
    ...req,
    depolarizingWeight: 0,
    readoutBitFlipProbability: 0.2,
  });
  assert.ok(Math.abs(value(r.diagnostic.compression.objective) - 0.4) < 5e-4);
  assert.ok(Math.abs(value(r.diagnostic.compression.penalty) - 0.64) < 5e-4);
  const uniform = evaluateSyntheticAssignmentQaoaLandscape({
    ...req,
    depolarizingWeight: 0,
    readoutBitFlipProbability: 0.5,
  });
  assert.equal(value(uniform.diagnostic.compression.total), 1);
  assert.throws(
    () => evaluateSyntheticAssignmentQaoaLandscape({ ...req, readoutBitFlipProbability: 1.1 }),
    /Invalid/,
  );
});
