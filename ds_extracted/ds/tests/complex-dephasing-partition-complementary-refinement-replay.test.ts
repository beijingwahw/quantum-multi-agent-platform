import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchComplexDephasingOneBitPartition } from '../src/research/complex-dephasing-one-bit-partition-search.js';
import { refineComplexDephasingOneBitPartition } from '../src/research/complex-dephasing-partition-complementary-refinement.js';
import { verifyComplexDephasingPartitionComplementaryRefinement } from '../src/research/complex-dephasing-partition-complementary-refinement-replay.js';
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
test('refinement independently certifies full non-dyadic partition envelope and rejects omissions', () => {
  const p = searchComplexDephasingOneBitPartition(r),
    q = refineComplexDephasingOneBitPartition(r, p);
  const v = verifyComplexDephasingPartitionComplementaryRefinement(r, p, q);
  assert.equal(v.status, 'verified-complex-one-bit-complementary-refinement');
  assert.deepEqual(v.certificate?.exactGlobalOptimum, { numerator: '1', denominator: '1' });
  assert.deepEqual(v.certificate?.refinedGlobalFidelityUpperBound, {
    numerator: '1',
    denominator: '1',
  });
  const bad = structuredClone(q);
  bad.certificate!.refinements[1]!.cells[0] = null;
  assert.equal(
    verifyComplexDephasingPartitionComplementaryRefinement(r, p, bad).status,
    'proof-mismatch',
  );
  const bad2 = structuredClone(q);
  bad2.certificate!.refinedCells--;
  assert.equal(
    verifyComplexDephasingPartitionComplementaryRefinement(r, p, bad2).status,
    'proof-mismatch',
  );
});
