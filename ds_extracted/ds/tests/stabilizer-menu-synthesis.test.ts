import { test } from 'node:test';
import assert from 'node:assert/strict';
import { synthesizeStabilizerMenuCandidate } from '../src/research/stabilizer-menu-synthesis.js';
import { planStabilizerDiagonalMeasurements } from '../src/research/stabilizer-diagonal-plan.js';
const settings = ['XYY', 'XZZ', 'YXX', 'YXY', 'YYX', 'YZY', 'ZXX'].map((b) => ({
  id: b,
  generators: [...b].map((p, q) =>
    Array.from({ length: 3 }, (_, j) => (q === j ? p : 'I')).join(''),
  ),
}));
const observable = ['IXI', 'XYY', 'YII', 'YIX', 'YYI', 'YZY', 'ZXI', 'ZXX'].map((pauli) => ({
  pauli,
  coefficient: 1,
}));
test('actual finite Pauli cover has greedy 5 settings and exact optimum 4; synthesized tables reconstruct exact Hamiltonian', () => {
  const r = synthesizeStabilizerMenuCandidate({
    qubits: 3,
    observable,
    settings,
    maxSearchNodes: 100000,
    candidateId: 'exact',
  });
  assert.equal(r.status, 'exact-minimum-setting-cover');
  assert.equal(r.greedyCount, 5);
  assert.equal(r.selectedCount, 4);
  assert.equal(r.lowerBound, 4);
  assert.equal(r.candidate.settings.length, 4);
  const p = planStabilizerDiagonalMeasurements({
    qubits: 3,
    observable,
    totalShots: 100,
    maxAllocationIterations: 1000,
    candidates: [r.candidate],
  });
  assert.equal(p.candidates[0]!.exactReconstruction, true);
});
test('bounded search keeps a reproducible feasible candidate without claiming exact setting count', () => {
  const r = synthesizeStabilizerMenuCandidate({
    qubits: 3,
    observable,
    settings,
    maxSearchNodes: 1,
    candidateId: 'bounded',
  });
  assert.equal(r.status, 'bounded-feasible-setting-cover');
  assert.equal(r.selectedCount, 5);
  assert.ok(r.lowerBound < r.selectedCount);
  assert.equal(
    planStabilizerDiagonalMeasurements({
      qubits: 3,
      observable,
      totalShots: 100,
      maxAllocationIterations: 1000,
      candidates: [r.candidate],
    }).candidates[0]!.exactReconstruction,
    true,
  );
});
test('Bell signs, scalar offsets, and invisible target terms are handled exactly', () => {
  const obs = [
    { pauli: 'II', coefficient: 8 },
    { pauli: 'XX', coefficient: 1 },
    { pauli: 'ZZ', coefficient: 1 },
    { pauli: 'YY', coefficient: 1 },
  ];
  const r = synthesizeStabilizerMenuCandidate({
    qubits: 2,
    observable: obs,
    settings: [{ id: 'Bell', generators: ['XX', 'ZZ'] }],
    maxSearchNodes: 100,
    candidateId: 'b',
  });
  assert.deepEqual(r.candidate!.settings[0]!.diagonalValues, [1, 1, 1, -3]);
  assert.equal(r.candidate!.scalarOffset, 8);
  const invisible = synthesizeStabilizerMenuCandidate({
    qubits: 1,
    observable: [{ pauli: 'Z', coefficient: 1 }],
    settings: [{ id: 'x', generators: ['X'] }],
    maxSearchNodes: 100,
    candidateId: 'n',
  });
  assert.equal(invisible.status, 'infeasible-declared-menu');
  assert.deepEqual(invisible.missingTerms, ['Z']);
  assert.equal(invisible.candidate, null);
});
