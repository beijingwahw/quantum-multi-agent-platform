import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyWeightedTaylorOdeBlockNorm } from '../src/research/weighted-taylor-ode-block-norm.js';
const z = (n: number) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: 1 });
test('actual finite weighted Taylor system has independently certified normalized operator norm', () => {
  const r = {
    normalizedMatrix: [[z(1)]],
    initial: [z(1)],
    steps: 9,
    sqrtSteps: 3,
    order: 1,
    normalizedStep: { numerator: '1', denominator: '4' },
    epsilon: { numerator: '1', denominator: '100' },
    maxIntegerBits: 2048,
  };
  const p = certifyWeightedTaylorOdeBlockNorm(r);
  assert.equal(p.status, 'certified-weighted-Taylor-block-normalization');
  assert.equal(p.certificate?.systemDimension, 19);
  assert.equal(p.certificate?.spectralNormAtMostOneCertified, true);
  assert.equal(p.certificate?.blockEncodingCircuitConstructed, false);
});
