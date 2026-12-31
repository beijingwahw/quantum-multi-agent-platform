import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteBpxDirectConditionComparison } from '../src/research/finite-bpx-direct-condition-comparison.js';
import { verifyFiniteBpxDirectConditionComparison } from '../src/research/finite-bpx-direct-condition-comparison-replay.js';
test('independent boundary-edge count verifies condition improvement and rejects fictitious condition bound', () => {
  const r = {
      spatialDimension: 1,
      finestLevel: 3,
      maxFineNodes: 7,
      maxIntegerBits: 256,
      dyadicBits: 5,
      maxPsdChecks: 40,
    },
    p = certifyFiniteBpxDirectConditionComparison(r),
    v = verifyFiniteBpxDirectConditionComparison(r, p);
  assert.equal(v.status, 'verified-finite-BPX-direct-condition-comparison');
  assert.equal(v.certificate?.strictConditionImprovementEstablished, true);
  const bad = structuredClone(p);
  bad.certificate!.directConditionLower.numerator = '99';
  assert.equal(verifyFiniteBpxDirectConditionComparison(r, bad).status, 'proof-mismatch');
});
