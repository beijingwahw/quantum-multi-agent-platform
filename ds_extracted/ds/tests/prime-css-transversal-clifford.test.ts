import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyPrimeCssTransversalClifford,
  type CenteredPrimeClifford,
} from '../src/research/prime-css-transversal-clifford.js';
import type { PrimeCssLogicalCode } from '../src/research/prime-css-logical-certificate.js';
const xChecks = [
    [1, 1, 1, 1, 0, 0, 0],
    [1, 1, 0, 0, 1, 1, 0],
    [1, 0, 1, 0, 1, 0, 1],
  ],
  signs = [1, 2, 2, 1, 2, 1, 1];
const code: PrimeCssLogicalCode = {
  contextId: 'centered-qutrit-clifford',
  prime: 3,
  physicalQudits: 7,
  xChecks,
  zChecks: xChecks.map((row) => row.map((a, i) => a * signs[i]!)),
  logicalX: [Array<number>(7).fill(1)],
  logicalZ: [signs],
};
test('signed transversal centered Fourier and quadratic phase gates preserve qutrit CSS stabilizers and dual logical images', () => {
  const site = (plus: CenteredPrimeClifford, minus: CenteredPrimeClifford) =>
    signs.map((s) => [s === 1 ? plus : minus]);
  const h = certifyPrimeCssTransversalClifford({
    code,
    sitePrograms: site('F', 'Finv'),
    expectedLogicalImages: [
      [0, 1],
      [2, 0],
    ],
  });
  assert.equal(h.status, 'certified');
  assert.deepEqual(h.certificate?.logicalImages, [
    [0, 1],
    [2, 0],
  ]);
  const s = certifyPrimeCssTransversalClifford({
    code,
    sitePrograms: site('P', 'Pinv'),
    expectedLogicalImages: [
      [1, 1],
      [0, 1],
    ],
  });
  assert.equal(s.status, 'certified');
  assert.equal(
    certifyPrimeCssTransversalClifford({ code, sitePrograms: site('F', 'F') }).status,
    'stabilizer-not-preserved',
  );
  assert.equal(
    certifyPrimeCssTransversalClifford({
      code,
      sitePrograms: site('F', 'Finv'),
      expectedLogicalImages: [
        [1, 0],
        [0, 1],
      ],
    }).status,
    'logical-image-mismatch',
  );
});
