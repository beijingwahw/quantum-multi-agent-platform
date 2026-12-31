import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileCssMixedErrorErasureAdmission } from '../src/core/qpu/css-mixed-error-erasure-admission.js';
import { verifyCssMixedErrorErasureAdmission } from '../src/core/qpu/css-mixed-error-erasure-admission-replay.js';
const h = ['1111000', '1100110', '1010101'];
const r = {
  search: {
    qubits: 7,
    xChecks: h,
    zChecks: h,
    initialWeightCutoff: 7,
    maximumNodesPerSector: 1000,
    maximumRoundsPerSector: 8,
  },
  maximumUnknownPauliErrors: 0,
  maximumKnownErasures: 2,
  requireExactDistance: true,
};
test('distance three proves two known erasures or one unknown error, not one of each', () => {
  const p = compileCssMixedErrorErasureAdmission(r);
  assert.equal(p.status, 'verified-css-mixed-error-erasure-admitted');
  assert.equal(
    verifyCssMixedErrorErasureAdmission(r, p).status,
    'verified-css-mixed-error-erasure-admission-replay',
  );
  assert.equal(
    compileCssMixedErrorErasureAdmission({
      ...r,
      maximumUnknownPauliErrors: 1,
      maximumKnownErasures: 0,
    }).status,
    'verified-css-mixed-error-erasure-admitted',
  );
  assert.equal(
    compileCssMixedErrorErasureAdmission({
      ...r,
      maximumUnknownPauliErrors: 1,
      maximumKnownErasures: 1,
    }).status,
    'css-mixed-error-erasure-guarantee-withheld',
  );
  assert.equal(
    verifyCssMixedErrorErasureAdmission({ ...r, maximumKnownErasures: 3 }, p).status,
    'proof-mismatch',
  );
});
