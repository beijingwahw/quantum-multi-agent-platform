import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteBpxDiscreteSpectralBracket } from '../src/research/finite-bpx-discrete-spectral-bracket.js';
const f = (n: number, d = 1) => ({ numerator: n, denominator: d });
test('exact one-dimensional two-level BPX spectrum enclosed by [2,4], with multilevel nullity one', () => {
  const r = {
    spatialDimension: 1,
    finestLevel: 2,
    maxFineNodes: 3,
    maxIntegerBits: 128,
    lambdaLower: f(2),
    lambdaUpper: f(4),
  };
  const p = certifyFiniteBpxDiscreteSpectralBracket(r);
  assert.equal(p.status, 'certified-finite-BPX-positive-spectrum-bracket');
  assert.equal(p.certificate?.gramNullity, 1);
  assert.deepEqual(p.certificate?.positiveSpectrumConditionUpper, {
    numerator: '2',
    denominator: '1',
  });
  assert.equal(
    certifyFiniteBpxDiscreteSpectralBracket({ ...r, lambdaUpper: f(3) }).status,
    'BPX-positive-spectrum-bracket-withheld',
  );
});
