import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyPrimeCssTransversalSum } from '../src/research/prime-css-transversal-sum.js';
import type { PrimeCssLogicalCode } from '../src/research/prime-css-logical-certificate.js';
const xChecks = [
    [1, 1, 1, 1, 0, 0, 0],
    [1, 1, 0, 0, 1, 1, 0],
    [1, 0, 1, 0, 1, 0, 1],
  ],
  signs = [1, 2, 2, 1, 2, 1, 1];
const code: PrimeCssLogicalCode = {
  contextId: 'qutrit-sum',
  prime: 3,
  physicalQudits: 7,
  xChecks,
  zChecks: xChecks.map((row) => row.map((a, i) => a * signs[i]!)),
  logicalX: [Array<number>(7).fill(1)],
  logicalZ: [signs],
};
test('seven actual transversal qutrit SUM pairs certify the exact two-logical Weyl map', () => {
  const images = [
    [1, 1, 0, 0],
    [0, 1, 0, 0],
    [0, 0, 1, 0],
    [0, 0, 2, 1],
  ];
  const e = certifyPrimeCssTransversalSum({
    control: code,
    target: code,
    expectedLogicalImages: images,
  });
  assert.equal(e.status, 'certified');
  assert.deepEqual(e.certificate?.logicalImages, images);
  assert.equal(e.certificate?.physicalPairs, 7);
  const wrong = images.map((row) => [...row]);
  wrong[0] = [1, 0, 0, 0];
  assert.equal(
    certifyPrimeCssTransversalSum({ control: code, target: code, expectedLogicalImages: wrong })
      .status,
    'logical-image-mismatch',
  );
  assert.throws(
    () =>
      certifyPrimeCssTransversalSum({
        control: code,
        target: {
          contextId: 'one',
          prime: 3,
          physicalQudits: 1,
          xChecks: [],
          zChecks: [],
          logicalX: [[1]],
          logicalZ: [[1]],
        },
      }),
    /Incompatible/,
  );
});
