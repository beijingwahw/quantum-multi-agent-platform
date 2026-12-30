import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchComplexDephasingOneBitPartition } from '../src/research/complex-dephasing-one-bit-partition-search.js';
import { refineComplexDephasingOneBitPartition } from '../src/research/complex-dephasing-partition-complementary-refinement.js';
const z = (n: number, d = 1, im = 0) => ({
  realNumerator: n,
  imaginaryNumerator: im,
  denominator: d,
});
const r = {
  labels: [
    {
      id: 'plus-i',
      weightedCorrelation: [
        [z(1, 3), z(0, 3, 1)],
        [z(0, 3, -1), z(1, 3)],
      ],
    },
    {
      id: 'minus-i',
      weightedCorrelation: [
        [z(1, 3), z(0, 3, -1)],
        [z(0, 3, 1), z(1, 3)],
      ],
    },
    {
      id: 'plus-i2',
      weightedCorrelation: [
        [z(1, 3), z(0, 3, 1)],
        [z(0, 3, -1), z(1, 3)],
      ],
    },
  ],
  maxPartitions: 4,
  maxIntegerBits: 128,
  dyadicDualBits: 8,
  maxPrimalPhaseAssignments: 4,
  maxDualPsdChecks: 64,
  maxTotalPhaseAssignments: 28,
  maxTotalDualPsdChecks: 448,
};
test('non-dyadic exact complementary dual transforms complete dyadic bracket into exact global optimum', () => {
  const p = searchComplexDephasingOneBitPartition(r);
  assert.equal(p.certificate?.exactGlobalOptimum, null);
  const q = refineComplexDephasingOneBitPartition(r, p);
  assert.equal(q.status, 'certified-refined-complex-one-bit-partition-optimum');
  assert.equal(q.certificate?.refinedCells, 7);
  assert.deepEqual(q.certificate?.exactGlobalOptimum, { numerator: '1', denominator: '1' });
  assert.equal(q.certificate?.selectedMask, 2);
});
