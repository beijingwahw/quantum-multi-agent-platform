import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyCzzdHomogeneousModularResultant,
  certifyCzzdHomogeneousModularSquareFree,
} from '../src/research/czzd-homogeneous-modular-resultant.js';
test('homogeneous resultant retains infinity roots and detects repeated projective factors', () => {
  const f = certifyCzzdHomogeneousModularResultant({ first: [1, 0], second: [2, 0] });
  assert.equal(f.certificate.resultant, 0);
  assert.equal(f.certificate.sharedInfinityRoot, true);
  const g = certifyCzzdHomogeneousModularResultant({ first: [1, 0], second: [0, 1] });
  assert.equal(g.certificate.resultant, 1);
  assert.equal(g.certificate.commonProjectiveRootOverAlgebraicClosure, false);
  assert.equal(
    certifyCzzdHomogeneousModularSquareFree([1, 0, 0]).status,
    'repeated-projective-root',
  );
  assert.equal(
    certifyCzzdHomogeneousModularSquareFree([0, 1, 0]).status,
    'certified-projectively-square-free',
  );
  assert.equal(
    certifyCzzdHomogeneousModularSquareFree([1, 2, 1]).status,
    'repeated-projective-root',
  );
  assert.equal(certifyCzzdHomogeneousModularSquareFree([0, 0, 0]).status, 'zero-homogeneous-form');
});
