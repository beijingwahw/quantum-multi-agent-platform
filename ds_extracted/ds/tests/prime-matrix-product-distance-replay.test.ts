import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyPrimeMatrixProductDistanceCriterion } from '../src/research/prime-matrix-product-distance-criterion.js';
import { verifyPrimeMatrixProductDistanceCriterion } from '../src/research/prime-matrix-product-distance-replay.js';
test('independent support-rank exact product distance verifies a strictly stronger bound', () => {
  const r = {
      prime: 2,
      definingMatrix: [
        [1, 1, 1],
        [1, 1, 0],
      ],
      constituentGenerators: [[[1, 1, 0]], [[0, 0, 1]]],
      maxPrefixWords: 6,
      maxConstituentWords: 4,
      maxCriterionBranches: 32,
    },
    p = certifyPrimeMatrixProductDistanceCriterion(r),
    q = verifyPrimeMatrixProductDistanceCriterion(r, p, 100);
  assert.equal(q.status, 'verified-prime-matrix-product-distance-criterion');
  assert.equal(q.certificate?.exactClassicalDistance, 2);
  assert.equal(q.certificate?.equality, false);
  const bad = structuredClone(p);
  if (!bad.certificate) throw new Error('missing criterion');
  bad.certificate.certifiedLowerBound = 3;
  assert.equal(verifyPrimeMatrixProductDistanceCriterion(r, bad, 100).status, 'proof-mismatch');
});
