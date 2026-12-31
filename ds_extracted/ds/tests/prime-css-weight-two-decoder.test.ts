import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyPrimeCssWeightTwoDecoder } from '../src/research/prime-css-weight-two-decoder.js';
import type { PrimeCssLogicalCode } from '../src/research/prime-css-logical-certificate.js';
const xChecks = [
    [1, 1, 1, 1, 0, 0, 0],
    [1, 1, 0, 0, 1, 1, 0],
    [1, 0, 1, 0, 1, 0, 1],
  ],
  signs = [1, 2, 2, 1, 2, 1, 1];
const code: PrimeCssLogicalCode = {
  contextId: 'qutrit-weight-two',
  prime: 3,
  physicalQudits: 7,
  xChecks,
  zChecks: xChecks.map((row) => row.map((a, i) => a * signs[i]!)),
  logicalX: [Array<number>(7).fill(1)],
  logicalZ: [signs],
};
test('exact qutrit uniform weight-two coset census preserves all single-site correction columns', () => {
  const e = certifyPrimeCssWeightTwoDecoder({ code, maxErrors: 10000 });
  assert.equal(e.status, 'certified');
  assert.ok(e.certificate);
  const c = e.certificate;
  assert.equal(c.weightTwoErrors, 1344);
  assert.equal(c.correctedWeightTwo, 528);
  assert.equal(c.uncorrectedWeightTwo, 816);
  assert.deepEqual(c.leadingHomogeneousDepolarizingFailureCoefficient, {
    numerator: '51',
    denominator: '4',
  });
  assert.equal(c.correctedWeightTwo + c.uncorrectedWeightTwo, 1344);
  assert.ok(c.novelCorrectedWeightTwo > 0);
  assert.ok(c.uncorrectedWeightTwo < 1176);
  assert.equal(
    BigInt(c.leadingHomogeneousDepolarizingFailureCoefficient.numerator) * 64n,
    BigInt(c.uncorrectedWeightTwo) *
      BigInt(c.leadingHomogeneousDepolarizingFailureCoefficient.denominator),
  );
  assert.equal(
    certifyPrimeCssWeightTwoDecoder({ code, maxErrors: 100 }).status,
    'enumeration-budget-exhausted',
  );
});
