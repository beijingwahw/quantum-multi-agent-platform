import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyAbstractCssComponentHadamardDeformation,
  type AbstractCssComponentHadamardDeformationRequest,
} from '../src/research/abstract-css-component-hadamard-deformation.js';
import { verifyAbstractCssComponentHadamardDeformation } from '../src/research/abstract-css-component-hadamard-deformation-replay.js';
const r: AbstractCssComponentHadamardDeformationRequest = {
  syndrome: {
    dataIds: ['a', 'b', 'c', 'd'],
    checks: [
      { id: 'x', basis: 'X', dataIds: ['a', 'b'] },
      { id: 'z', basis: 'Z', dataIds: ['c'] },
    ],
    gateOrder: [
      { id: 'xa', checkId: 'x', dataId: 'a' },
      { id: 'zc', checkId: 'z', dataId: 'c' },
      { id: 'xb', checkId: 'x', dataId: 'b' },
    ],
    maximumWork: 10000,
  },
  flippedDataIds: ['a', 'b'],
  maximumIndependentOrderWork: 100000,
  maximumIndependentSymplecticWork: 100000,
};
test('component-complete H swaps original CSS check direction, mixed support remains outside CSS', () => {
  const p = certifyAbstractCssComponentHadamardDeformation(r);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.components, [
    { dataIds: ['a', 'b'], checkIds: ['x'] },
    { dataIds: ['c'], checkIds: ['z'] },
    { dataIds: ['d'], checkIds: [] },
  ]);
  assert.deepEqual(p.certificate.flippedCheckIds, ['x']);
  assert.equal(p.certificate.transformed.checks[0]!.basis, 'Z');
  assert.equal(p.certificate.gateConjugation[0]!.transformedControl, 'a');
  assert.equal(p.certificate.logicalQubits, 2);
  assert.equal(
    verifyAbstractCssComponentHadamardDeformation(r, p).status,
    'verified-component-Hadamard-abstract-CSS-deformation',
  );
  assert.equal(
    certifyAbstractCssComponentHadamardDeformation({ ...r, flippedDataIds: ['a'] }).status,
    'component-Hadamard-mixed-CSS-support-withheld',
  );
  const bad = structuredClone(p);
  bad.certificate.gateConjugation[0]!.transformedControl = 'x';
  assert.equal(verifyAbstractCssComponentHadamardDeformation(r, bad).status, 'proof-mismatch');
});
