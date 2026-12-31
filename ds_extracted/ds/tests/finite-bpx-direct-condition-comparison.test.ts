import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteBpxDirectConditionComparison } from '../src/research/finite-bpx-direct-condition-comparison.js';
test('finite 7-node Poisson BPX condition upper is strictly below direct exact Rayleigh lower bound 13', () => {
  const r = {
    spatialDimension: 1,
    finestLevel: 3,
    maxFineNodes: 7,
    maxIntegerBits: 256,
    dyadicBits: 5,
    maxPsdChecks: 40,
  };
  const p = certifyFiniteBpxDirectConditionComparison(r);
  assert.equal(p.status, 'certified-finite-BPX-direct-condition-comparison');
  assert.deepEqual(p.certificate?.directConditionLower, { numerator: '13', denominator: '1' });
  assert.equal(p.certificate?.strictConditionImprovementEstablished, true);
  assert.equal(p.certificate?.endToEndQuantumSpeedupEstablished, false);
});
