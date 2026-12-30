import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyPrimeCssLogicalBasis,
  certifyPrimeCssDistance,
  type PrimeCssLogicalCode,
} from '../src/research/prime-css-logical-certificate.js';
const xChecks = [
  [1, 1, 1, 1, 0, 0, 0],
  [1, 1, 0, 0, 1, 1, 0],
  [1, 0, 1, 0, 1, 0, 1],
];
const signs = [1, 2, 2, 1, 2, 1, 1];
const c: PrimeCssLogicalCode = {
  contextId: 'qutrit-steane-signed-css',
  prime: 3,
  physicalQudits: 7,
  xChecks,
  zChecks: xChecks.map((row) => row.map((x, i) => x * signs[i]!)),
  logicalX: [Array<number>(7).fill(1)],
  logicalZ: [signs],
};
test('signed qutrit Steane CSS basis has exact dual Weyl pair and distance three', () => {
  const basis = certifyPrimeCssLogicalBasis(c);
  assert.equal(basis.logicalQudits, 1);
  const d = certifyPrimeCssDistance({ code: c, maximumWeight: 3, maxCandidates: 10000 });
  assert.equal(d.status, 'certified-exact-distance');
  assert.equal(d.certificate.distance, 3);
  const w = d.certificate.witness;
  assert.equal(w.vector.filter((x) => x !== 0).length, 3);
  assert.equal(
    certifyPrimeCssDistance({ code: c, maximumWeight: 2, maxCandidates: 10000 }).certificate
      .provenLowerBound,
    3,
  );
  const small = certifyPrimeCssDistance({ code: c, maximumWeight: 3, maxCandidates: 1 });
  assert.equal(small.status, 'candidate-budget-exhausted');
  assert.equal(small.certificate.provenLowerBound, 1);
  assert.throws(() => certifyPrimeCssLogicalBasis({ ...c, zChecks: xChecks }), /commute/);
  assert.throws(
    () => certifyPrimeCssLogicalBasis({ ...c, logicalZ: [signs.map((x) => (2 * x) % 3)] }),
    /dual/,
  );
});
