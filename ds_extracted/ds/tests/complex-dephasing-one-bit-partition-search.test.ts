import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchComplexDephasingOneBitPartition } from '../src/research/complex-dephasing-one-bit-partition-search.js';
const z = (n: number, d = 1, im = 0) => ({
  realNumerator: n,
  imaginaryNumerator: im,
  denominator: d,
});
const r = {
  labels: [
    {
      id: 'positive-i',
      weightedCorrelation: [
        [z(1, 2), z(0, 2, 1)],
        [z(0, 2, -1), z(1, 2)],
      ],
    },
    {
      id: 'negative-i',
      weightedCorrelation: [
        [z(1, 2), z(0, 2, -1)],
        [z(0, 2, 1), z(1, 2)],
      ],
    },
  ],
  maxPartitions: 2,
  maxIntegerBits: 128,
  dyadicDualBits: 4,
  maxPrimalPhaseAssignments: 4,
  maxDualPsdChecks: 32,
  maxTotalPhaseAssignments: 12,
  maxTotalDualPsdChecks: 96,
};
test('automatic complete complex partition separates opposite imaginary recovery phases', () => {
  const p = searchComplexDephasingOneBitPartition(r);
  assert.equal(p.status, 'certified-automatic-complex-one-bit-partition-optimum');
  assert.deepEqual(p.certificate?.exactGlobalOptimum, { numerator: '1', denominator: '1' });
  assert.equal(p.certificate?.selectedMask, 2);
  assert.equal(p.certificate?.cellCount, 3);
  assert.equal(p.certificate?.phaseAssignmentsEvaluated, 12);
});
test('aggregate worst-case cap withholds before incomplete partition work', () => {
  assert.equal(
    searchComplexDephasingOneBitPartition({ ...r, maxTotalPhaseAssignments: 11 }).status,
    'complex-partition-search-aggregate-budget-withheld',
  );
  assert.equal(
    searchComplexDephasingOneBitPartition({ ...r, maxTotalDualPsdChecks: 95 }).status,
    'complex-partition-search-aggregate-budget-withheld',
  );
  assert.equal(
    searchComplexDephasingOneBitPartition({ ...r, maxPartitions: 1 }).status,
    'complex-partition-search-aggregate-budget-withheld',
  );
});
