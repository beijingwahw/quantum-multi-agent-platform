import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyPrimeCssSingleSiteLookup } from '../src/research/prime-css-single-site-lookup.js';
import {
  certifyPrimeCssLogicalBasis,
  type PrimeCssLogicalCode,
} from '../src/research/prime-css-logical-certificate.js';
const xChecks = [
    [1, 1, 1, 1, 0, 0, 0],
    [1, 1, 0, 0, 1, 1, 0],
    [1, 0, 1, 0, 1, 0, 1],
  ],
  signs = [1, 2, 2, 1, 2, 1, 1];
const code: PrimeCssLogicalCode = {
  contextId: 'qutrit-lookup',
  prime: 3,
  physicalQudits: 7,
  xChecks,
  zChecks: xChecks.map((row) => row.map((a, i) => a * signs[i]!)),
  logicalX: [Array<number>(7).fill(1)],
  logicalZ: [signs],
};
test('exact qutrit Steane lookup corrects each nontrivial single-site Weyl error and identity', () => {
  const e = certifyPrimeCssSingleSiteLookup({ code, maxErrors: 1000 });
  assert.equal(e.status, 'certified');
  assert.ok(e.certificate);
  assert.equal(e.certificate.enumeratedErrors, 57);
  assert.equal(e.certificate.distinctSyndromes, 57);
  const basis = certifyPrimeCssLogicalBasis(code);
  for (let i = 0; i < 7; i++)
    for (let a = 0; a < 3; a++)
      for (let b = 0; b < 3; b++) {
        const x = Array<number>(7).fill(0),
          z = [...x];
        x[i] = a;
        z[i] = b;
        const c = basis.classify(x, z);
        const row: { correctionX: number[]; correctionZ: number[] } | null = e.certificate.lookup(
          c.xSyndrome,
          c.zSyndrome,
        );
        assert.ok(row);
        const residual = basis.classify(
          x.map((v, j) => (v + row.correctionX[j]!) % 3),
          z.map((v, j) => (v + row.correctionZ[j]!) % 3),
        );
        assert.ok(
          [
            ...residual.xSyndrome,
            ...residual.zSyndrome,
            ...residual.logicalX,
            ...residual.logicalZ,
          ].every((q) => q === 0),
        );
      }
  assert.equal(
    certifyPrimeCssSingleSiteLookup({ code, maxErrors: 56 }).status,
    'enumeration-budget-exhausted',
  );
  const one = {
    contextId: 'one-unencoded',
    prime: 3,
    physicalQudits: 1,
    xChecks: [],
    zChecks: [],
    logicalX: [[1]],
    logicalZ: [[1]],
  };
  assert.equal(
    certifyPrimeCssSingleSiteLookup({ code: one, maxErrors: 20 }).status,
    'ambiguous-single-site-syndrome',
  );
});
