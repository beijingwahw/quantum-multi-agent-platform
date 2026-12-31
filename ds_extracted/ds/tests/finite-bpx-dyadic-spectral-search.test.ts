import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchFiniteBpxDyadicSpectralBracket } from '../src/research/finite-bpx-dyadic-spectral-search.js';
test('automatic exact PSD tightening finds [2,4] finite BPX spectrum without floating eigenvalues', () => {
  const r = {
    spatialDimension: 1,
    finestLevel: 2,
    maxFineNodes: 3,
    maxIntegerBits: 128,
    dyadicBits: 4,
    maxPsdChecks: 32,
  };
  const p = searchFiniteBpxDyadicSpectralBracket(r);
  assert.equal(p.status, 'certified-BPX-dyadic-spectral-bracket-search');
  assert.deepEqual(p.certificate?.lambdaLower, { numerator: '2', denominator: '1' });
  assert.deepEqual(p.certificate?.lambdaUpper, { numerator: '4', denominator: '1' });
  assert.equal(p.certificate?.gridOptimalityEstablished, false);
  const q = searchFiniteBpxDyadicSpectralBracket({ ...r, maxPsdChecks: 1 });
  assert.equal(q.status, 'certified-BPX-dyadic-spectral-bracket-search');
  assert.equal(q.certificate?.psdChecks, 1);
});
