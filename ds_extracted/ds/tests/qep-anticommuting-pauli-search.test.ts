import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyQepAnticommutingPauliSearch } from '../src/research/qep-anticommuting-pauli-search.js';
test('exact minimum fixed Pauli coupling obeys every independently variable term including probe', () => {
  const r = {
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
    p = certifyQepAnticommutingPauliSearch(r);
  assert.equal(p.status, 'certified-QEP-anticommutation-complete-census');
  if (p.status !== 'certified-QEP-anticommutation-complete-census')
    throw new Error('Expected census');
  assert.equal(p.certificate.minimumCostPauli, 'YX');
  assert.equal(p.certificate.minimumCost, 3);
  const impossible = certifyQepAnticommutingPauliSearch({
    ...r,
    variableTerms: [
      { id: 'x', pauli: 'XI' },
      { id: 'z', pauli: 'ZI' },
      { id: 'y', pauli: 'YI' },
    ],
  });
  assert.equal(impossible.status, 'certified-QEP-anticommutation-inconsistent');
});
