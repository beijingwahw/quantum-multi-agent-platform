import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectNonpauliCodeAdaptation,
  type NonpauliCodeAdaptationRequest,
} from '../src/research/nonpauli-code-adaptation.js';
const c = (r: number) => ({ realNumerator: r, imaginaryNumerator: 0, denominator: 1 });
const flip = (n: number, mask: number) =>
  Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => c((i ^ mask) === j ? 1 : 0)),
  );
const basis = (n: number, i: number) => Array.from({ length: n }, (_, j) => c(j === i ? 1 : 0));
const r: NonpauliCodeAdaptationRequest = {
  originalCode: [basis(8, 0), basis(8, 7)],
  combinedErrors: [
    { id: 'I', family: 'existing', matrix: flip(8, 0) },
    { id: 'X1', family: 'existing', matrix: flip(8, 1) },
    { id: 'X2X3', family: 'new', matrix: flip(8, 6) },
  ],
  ancillaryErrorModels: [{ addedQubits: 1, errors: [{ id: 'I', matrix: flip(2, 0) }] }],
  candidates: [
    { id: 'clean-ancilla-code', addedQubits: 1, codeVectors: [basis(16, 0), basis(16, 1)] },
  ],
  maxWork: 100000,
  maxRationalBits: 256,
};
test('finite adaptation finds one explicitly clean extra qubit only after the original combined family fails', () => {
  const e = selectNonpauliCodeAdaptation(r);
  assert.equal(e.status, 'minimum-added-qubits-in-declared-candidates');
  assert.equal(e.selected?.addedQubits, 1);
  assert.equal(e.examined[0]?.report.status, 'combined-span-not-correctable');
  assert.equal(e.selected?.report.status, 'exact-correctable-combined-span');
  assert.equal(
    selectNonpauliCodeAdaptation({ ...r, maxWork: 1 }).status,
    'original-code-not-certified',
  );
});
test('the same candidate is rejected when declared ancillary X errors are included in the tensor span', () => {
  const e = selectNonpauliCodeAdaptation({
    ...r,
    ancillaryErrorModels: [
      {
        addedQubits: 1,
        errors: [
          { id: 'I', matrix: flip(2, 0) },
          { id: 'X', matrix: flip(2, 1) },
        ],
      },
    ],
  });
  assert.equal(e.status, 'no-correctable-declared-candidate');
  assert.throws(
    () => selectNonpauliCodeAdaptation({ ...r, ancillaryErrorModels: [] }),
    /candidate/,
  );
  assert.throws(
    () =>
      selectNonpauliCodeAdaptation({
        ...r,
        ancillaryErrorModels: [{ addedQubits: 1, errors: [{ id: 'X', matrix: flip(2, 1) }] }],
      }),
    /identity/,
  );
});
