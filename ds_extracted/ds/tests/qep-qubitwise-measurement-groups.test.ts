import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyQepAnticommutingPauliSearch } from '../src/research/qep-anticommuting-pauli-search.js';
import { certifyQepQubitwiseMeasurementGroups } from '../src/research/qep-qubitwise-measurement-groups.js';
test('anticommuting probe family includes noncompatible product bases; exact two-group minimum', () => {
  // P=YI anticommutes with XI, ZI, XZ and ZZ.
  const model = {
      qubits: 2,
      variableTerms: [
        { id: 'x', pauli: 'XI' },
        { id: 'z', pauli: 'ZI' },
        { id: 'xz', pauli: 'XZ' },
        { id: 'zz', pauli: 'ZZ' },
      ],
      axisCosts: [
        { X: 1, Y: 1, Z: 1 },
        { X: 1, Y: 1, Z: 1 },
      ],
      maximumCandidates: 16,
    },
    couplingRequest = { model, maximumFullPauliWords: 16 },
    couplingProof = certifyQepAnticommutingPauliSearch(model),
    r = {
      couplingRequest,
      couplingProof,
      trainableTermIds: ['x', 'z', 'xz', 'zz'],
      maximumSearchNodes: 1000,
    },
    p = certifyQepQubitwiseMeasurementGroups(r);
  assert.equal(p.certificate?.minimumProductBasisGroups, 2);
  assert.deepEqual(p.certificate?.groups.map((x) => x.productBasis).sort(), ['XZ', 'ZZ']);
  assert.equal(
    certifyQepQubitwiseMeasurementGroups({ ...r, maximumSearchNodes: 1 }).status,
    'QEP-measurement-group-search-cap-withheld',
  );
});
