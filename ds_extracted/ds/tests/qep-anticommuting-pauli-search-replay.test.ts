import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyQepAnticommutingPauliSearch } from '../src/research/qep-anticommuting-pauli-search.js';
import { verifyQepAnticommutingPauliSearch } from '../src/research/qep-anticommuting-pauli-search-replay.js';
test('independent full Pauli census verifies weighted optimum and contradictory term certificate', () => {
  const model = {
      qubits: 2,
      variableTerms: [
        { id: 'x', pauli: 'XI' },
        { id: 'probe', pauli: 'ZI' },
        { id: 'bond', pauli: 'IZ' },
      ],
      axisCosts: [
        { X: 1, Y: 2, Z: 1 },
        { X: 1, Y: 4, Z: 1 },
      ],
      maximumCandidates: 16,
    },
    r = { model, maximumFullPauliWords: 16 },
    p = certifyQepAnticommutingPauliSearch(model);
  assert.equal(
    verifyQepAnticommutingPauliSearch(r, p).status,
    'verified-QEP-anticommutation-complete-census',
  );
  if (p.status !== 'certified-QEP-anticommutation-complete-census')
    throw new Error('Expected census');
  assert.equal(
    verifyQepAnticommutingPauliSearch(r, {
      ...p,
      certificate: { ...p.certificate, minimumCostPauli: 'XX' },
    }).status,
    'proof-mismatch',
  );
  const impossible = {
    ...model,
    variableTerms: [
      { id: 'x', pauli: 'XI' },
      { id: 'z', pauli: 'ZI' },
      { id: 'y', pauli: 'YI' },
    ],
  };
  assert.equal(
    verifyQepAnticommutingPauliSearch(
      { ...r, model: impossible },
      certifyQepAnticommutingPauliSearch(impossible),
    ).status,
    'verified-QEP-anticommutation-inconsistent',
  );
});
