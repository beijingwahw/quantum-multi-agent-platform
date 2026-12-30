import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyPrimeMatrixProductDistanceCriterion } from '../src/research/prime-matrix-product-distance-criterion.js';
const base = {
  prime: 2,
  definingMatrix: [
    [1, 1, 1],
    [1, 1, 0],
  ],
  maxPrefixWords: 6,
  maxConstituentWords: 4,
  maxCriterionBranches: 32,
};
test('non-nested constituent codes strictly exceed standard matrix-product distance lower bound', () => {
  const p = certifyPrimeMatrixProductDistanceCriterion({
    ...base,
    constituentGenerators: [[[1, 1, 0]], [[0, 0, 1]]],
  });
  assert.equal(p.status, 'certified-matrix-product-distance-strictly-above-bound');
  assert.deepEqual(p.certificate?.prefixDistances, [3, 1]);
  assert.deepEqual(p.certificate?.normalizedMinimumCoefficientSets, [[[]], [[1]]]);
  assert.equal(p.certificate?.standardLowerBound, 1);
  assert.equal(p.certificate?.certifiedLowerBound, 2);
  assert.equal(p.certificate?.exactDistance, null);
});
test('nested code and first-row minimizing edge case attain the classical lower bound exactly', () => {
  const nested = certifyPrimeMatrixProductDistanceCriterion({
    ...base,
    constituentGenerators: [[[0, 0, 1]], [[0, 0, 1]]],
  });
  assert.equal(nested.certificate?.exactDistance, 1);
  assert.equal(nested.certificate?.witness?.matrixProductWord.filter((x) => x !== 0).length, 1);
  const first = certifyPrimeMatrixProductDistanceCriterion({
    ...base,
    definingMatrix: [
      [1, 0],
      [0, 1],
    ],
    constituentGenerators: [[[1, 0]], [[1, 1]]],
  });
  assert.equal(first.certificate?.exactDistance, 1);
  assert.equal(first.certificate?.witness?.lastRowIndex, 0);
});
