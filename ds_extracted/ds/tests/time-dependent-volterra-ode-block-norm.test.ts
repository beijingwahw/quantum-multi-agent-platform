import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyTimeDependentVolterraOdeBlockNorm } from '../src/research/time-dependent-volterra-ode-block-norm.js';
const z = (n: number) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: 1 });
test('exact finite Volterra matrix has norm at most one for a signed noncontractive scalar schedule', () => {
  const r = {
    sampleMatrices: Array.from({ length: 9 }, (_, i) => [[z(i < 4 ? -1 : 1)]]),
    initial: [z(1)],
    segments: 9,
    sqrtSegments: 3,
    samplesPerSegment: 1,
    sqrtSamplesPerSegment: 1,
    segmentDuration: { numerator: '1', denominator: '4' },
    matrixNormUpper: { numerator: '1', denominator: '1' },
    maxIntegerBits: 2048,
    maxPropagatorPairs: 55,
  };
  const p = certifyTimeDependentVolterraOdeBlockNorm(r);
  assert.equal(p.status, 'certified-Volterra-block-normalization');
  assert.equal(p.certificate?.scalarSystemDimension, 19);
  assert.equal(p.certificate?.spectralNormAtMostOneCertified, true);
});
