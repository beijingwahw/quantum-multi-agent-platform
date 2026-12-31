import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyQepAnticommutingPauliSearch } from '../src/research/qep-anticommuting-pauli-search.js';
import { certifyQepQubitwiseMeasurementGroups } from '../src/research/qep-qubitwise-measurement-groups.js';
import { verifyQepQubitwiseMeasurementGroups } from '../src/research/qep-qubitwise-measurement-groups-replay.js';
test('independent set partition replay verifies product basis minimum and detects incorrectly merged axes', () => {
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
  assert.equal(verifyQepQubitwiseMeasurementGroups(r, p).certificate?.minimumProductBasisGroups, 2);
  assert.ok(p.certificate);
  assert.equal(
    verifyQepQubitwiseMeasurementGroups(r, {
      ...p,
      certificate: {
        ...p.certificate,
        groups: [{ termIds: r.trainableTermIds, productBasis: 'XZ' }],
        minimumProductBasisGroups: 1,
      },
    }).status,
    'proof-mismatch',
  );
});
