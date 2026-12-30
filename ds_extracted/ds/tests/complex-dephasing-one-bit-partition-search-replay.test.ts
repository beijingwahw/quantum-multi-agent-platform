import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchComplexDephasingOneBitPartition } from '../src/research/complex-dephasing-one-bit-partition-search.js';
import { verifyComplexDephasingOneBitPartitionSearch } from '../src/research/complex-dephasing-one-bit-partition-search-replay.js';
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
test('complete automatic search independently replays seven cells and respects nonzero dyadic gap', () => {
  const p = searchComplexDephasingOneBitPartition(r),
    v = verifyComplexDephasingOneBitPartitionSearch(r, p);
  assert.equal(v.status, 'verified-automatic-complex-one-bit-partition-search');
  assert.equal(v.certificate?.cellCount, 7);
  assert.equal(v.certificate?.phaseAssignmentsIndependentlyReplayed, 28);
  assert.equal(v.certificate?.selectedMask, 2);
  assert.equal(v.certificate?.exactGlobalOptimum, null);
  const bad = structuredClone(p);
  bad.certificate!.cellSearchReports.pop();
  assert.equal(verifyComplexDephasingOneBitPartitionSearch(r, bad).status, 'proof-mismatch');
  const bad2 = structuredClone(p);
  bad2.certificate!.selectedMask = 4;
  assert.equal(verifyComplexDephasingOneBitPartitionSearch(r, bad2).status, 'proof-mismatch');
  const bad3 = structuredClone(p);
  bad3.certificate!.dualPsdChecks++;
  assert.equal(verifyComplexDephasingOneBitPartitionSearch(r, bad3).status, 'proof-mismatch');
});
