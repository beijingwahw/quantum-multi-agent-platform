import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyProductSupportUniformConfidence,
  type ProductSupportUniformConfidenceRequest,
} from '../src/research/product-support-uniform-confidence.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
const r: ProductSupportUniformConfidenceRequest = {
  assumptions: 'iid-raw-shots-fixed-declared-assignment-universe',
  agentCount: 4,
  firstTaskCount: 1,
  secondTaskCount: 1,
  rowLimit: 1,
  columnLimit: 1,
  totalReads: 1000,
  empiricalLowerCount: 600,
  empiricalUpperCount: 650,
  radius: f(1, 10),
  failureTarget: f(1, 1000),
  maxRationalBits: 256,
};
test('entire fixed assignment family yields exact simultaneous confidence around empirical optimum bounds', () => {
  const e = certifyProductSupportUniformConfidence(r);
  assert.equal(e.status, 'uniform-product-support-confidence-certified');
  assert.equal(e.log2FamilyCardinalityUpper, '6');
  assert.equal(e.failureUpperExponent2, '-13');
  assert.deepEqual(e.interval, { lower: f(1, 2), upper: f(3, 4) });
  assert.equal(
    certifyProductSupportUniformConfidence({
      ...r,
      totalReads: 100,
      empiricalLowerCount: 60,
      empiricalUpperCount: 65,
    }).status,
    'confidence-target-not-certified',
  );
});
test('unknown/unobserved label populations are still charged, invalid raw shots not renormalized and extreme exponents do not overflow', () => {
  const e = certifyProductSupportUniformConfidence({ ...r, agentCount: 1024 });
  assert.equal(e.status, 'confidence-target-not-certified');
  const huge = certifyProductSupportUniformConfidence({
    ...r,
    totalReads: Number.MAX_SAFE_INTEGER,
    empiricalLowerCount: 0,
    empiricalUpperCount: 0,
  });
  assert.equal(huge.status, 'uniform-product-support-confidence-certified');
  assert.deepEqual(huge.interval, { lower: f(0), upper: f(1, 10) });
  assert.throws(
    () => certifyProductSupportUniformConfidence({ ...r, firstTaskCount: 4, secondTaskCount: 1 }),
    /universe/,
  );
  assert.throws(
    () => certifyProductSupportUniformConfidence({ ...r, empiricalUpperCount: 1001 }),
    /universe/,
  );
});
