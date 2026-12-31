import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteFaultClusterDensity } from '../src/research/finite-fault-cluster-density.js';
import { verifyFiniteFaultClusterDensity } from '../src/research/finite-fault-cluster-density-replay.js';
const r = {
  vertices: 5,
  edges: [
    { u: 1, v: 0 },
    { u: 3, v: 2 },
  ],
  locations: [
    { id: 'joint', propagatedSupport: '10100' },
    { id: 'local', propagatedSupport: '00001' },
  ],
  blocks: [
    {
      id: 'mixed',
      faultLocationIds: ['joint', 'local'],
      residualSupports: ['01010'],
      correctionSupport: '00000',
    },
    { id: 'vacuum', faultLocationIds: [], residualSupports: [], correctionSupport: '00000' },
  ],
  minimumLargeComponentSize: 1,
  requiredDensity: { numerator: 1, denominator: 3 },
  maxFamilyWork: 100,
};
test('independent union-find density replay rejects forged values and context drift', () => {
  const result = certifyFiniteFaultClusterDensity(r);
  assert.equal(
    verifyFiniteFaultClusterDensity(r, result, 100).status,
    'verified-explicit-block-density',
  );
  assert.equal(verifyFiniteFaultClusterDensity(r, result, 2).status, 'replay-budget-exhausted');
  const forged = structuredClone(result);
  if (!forged.certificate) throw new Error('missing certificate');
  forged.certificate.violations++;
  assert.equal(verifyFiniteFaultClusterDensity(r, forged, 100).status, 'proof-mismatch');
  assert.equal(
    verifyFiniteFaultClusterDensity(
      { ...r, requiredDensity: { numerator: 1, denominator: 4 } },
      result,
      100,
    ).status,
    'proof-mismatch',
  );
});
