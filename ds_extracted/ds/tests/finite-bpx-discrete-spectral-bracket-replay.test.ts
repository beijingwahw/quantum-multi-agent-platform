import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteBpxDiscreteSpectralBracket } from '../src/research/finite-bpx-discrete-spectral-bracket.js';
import { verifyFiniteBpxDiscreteSpectralBracket } from '../src/research/finite-bpx-discrete-spectral-bracket-replay.js';
const f = (n: number, d = 1) => ({ numerator: n, denominator: d });
test('closed tensor hat formula and exact inverse independently verify two-level BPX spectrum', () => {
  const r = {
    spatialDimension: 1,
    finestLevel: 2,
    maxFineNodes: 3,
    maxIntegerBits: 128,
    lambdaLower: f(2),
    lambdaUpper: f(4),
  };
  const p = certifyFiniteBpxDiscreteSpectralBracket(r),
    v = verifyFiniteBpxDiscreteSpectralBracket(r, p);
  assert.equal(v.status, 'verified-finite-BPX-positive-spectrum-bracket');
  assert.deepEqual(v.certificate?.positiveSpectrumConditionUpper, {
    numerator: '2',
    denominator: '1',
  });
  const bad = structuredClone(p);
  bad.certificate!.laplacianInverse[0]![0]!.realNumerator = '4';
  assert.equal(verifyFiniteBpxDiscreteSpectralBracket(r, bad).status, 'proof-mismatch');
});
