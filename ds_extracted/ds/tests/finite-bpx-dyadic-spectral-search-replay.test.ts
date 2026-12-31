import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchFiniteBpxDyadicSpectralBracket } from '../src/research/finite-bpx-dyadic-spectral-search.js';
import { verifyFiniteBpxDyadicSpectralBracket } from '../src/research/finite-bpx-dyadic-spectral-search-replay.js';
test('independent seed and final congruence replay validates exact dyadic finite spectrum enclosure', () => {
  const r = {
      spatialDimension: 1,
      finestLevel: 2,
      maxFineNodes: 3,
      maxIntegerBits: 128,
      dyadicBits: 4,
      maxPsdChecks: 32,
    },
    p = searchFiniteBpxDyadicSpectralBracket(r),
    v = verifyFiniteBpxDyadicSpectralBracket(r, p);
  assert.equal(v.status, 'verified-BPX-dyadic-spectral-bracket-search');
  assert.deepEqual(v.certificate?.positiveSpectrumConditionUpper, {
    numerator: '2',
    denominator: '1',
  });
  const bad = structuredClone(p);
  bad.certificate!.psdChecks = 33;
  assert.equal(verifyFiniteBpxDyadicSpectralBracket(r, bad).status, 'proof-mismatch');
});
