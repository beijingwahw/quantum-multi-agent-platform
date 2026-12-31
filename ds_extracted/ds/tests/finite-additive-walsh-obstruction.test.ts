import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteAdditiveWalshObstruction } from '../src/research/finite-additive-walsh-obstruction.js';
const z = (n: number, im = 0) => ({ realNumerator: n, imaginaryNumerator: im, denominator: 1 });
const r = { inputBits: 2, maximumPreparationDegree: 1, maxWords: 4, maxIntegerBits: 128 };
test('uniform exact Walsh projection establishes XOR squared error one and AND squared error 1/16 for levels 0,1', () => {
  const xor = certifyFiniteAdditiveWalshObstruction({
    ...r,
    targetResponses: [[z(1)], [z(-1)], [z(-1)], [z(1)]],
  });
  assert.deepEqual(xor.certificate?.minimumUniformSquaredEuclideanError, {
    numerator: '1',
    denominator: '1',
  });
  assert.deepEqual(xor.certificate?.missingMasks, [3]);
  const and = certifyFiniteAdditiveWalshObstruction({
    ...r,
    targetResponses: [[z(0)], [z(0)], [z(0)], [z(1)]],
  });
  assert.deepEqual(and.certificate?.minimumUniformSquaredEuclideanError, {
    numerator: '1',
    denominator: '16',
  });
  const joint = certifyFiniteAdditiveWalshObstruction({
    ...r,
    maximumPreparationDegree: 2,
    targetResponses: [[z(1)], [z(-1)], [z(-1)], [z(1)]],
  });
  assert.equal(joint.certificate?.exactTargetInDegreeBoundedResponseSpace, true);
  assert.equal(joint.certificate?.fixedPhysicalDeviceRealizabilityEstablished, false);
});
test('joint imaginary component contributes exact norm error, incomplete word cap withholds', () => {
  const p = certifyFiniteAdditiveWalshObstruction({
    ...r,
    targetResponses: [[z(0, 1)], [z(0, -1)], [z(0, -1)], [z(0, 1)]],
  });
  assert.deepEqual(p.certificate?.minimumUniformSquaredEuclideanError, {
    numerator: '1',
    denominator: '1',
  });
  assert.equal(
    certifyFiniteAdditiveWalshObstruction({
      ...r,
      maxWords: 3,
      targetResponses: [[z(0)], [z(0)], [z(0)], [z(1)]],
    }).status,
    'Walsh-obstruction-word-budget-withheld',
  );
});
