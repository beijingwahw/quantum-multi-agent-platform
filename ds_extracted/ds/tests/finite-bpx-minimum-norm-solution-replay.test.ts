import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteBpxDiscreteSpectralBracket } from '../src/research/finite-bpx-discrete-spectral-bracket.js';
import { certifyFiniteBpxMinimumNormSolution } from '../src/research/finite-bpx-minimum-norm-solution.js';
import { verifyFiniteBpxMinimumNormSolution } from '../src/research/finite-bpx-minimum-norm-solution-replay.js';
const z = (n: number, d = 1, im = 0) => ({
    realNumerator: n,
    imaginaryNumerator: im,
    denominator: d,
  }),
  f = (n: number, d = 1) => ({ numerator: n, denominator: d });
test('recursive interpolation and exact residuals independently verify complex BPX minimum-norm coefficient state', () => {
  const spectralRequest = {
      spatialDimension: 1,
      finestLevel: 2,
      maxFineNodes: 3,
      maxIntegerBits: 128,
      lambdaLower: f(2),
      lambdaUpper: f(4),
    },
    spectralProof = certifyFiniteBpxDiscreteSpectralBracket(spectralRequest),
    r = { spectralRequest, spectralProof, rhs: [z(1, 1, 1), z(0), z(1, 1, 1)] };
  const p = certifyFiniteBpxMinimumNormSolution(r),
    v = verifyFiniteBpxMinimumNormSolution(r, p);
  assert.equal(v.status, 'verified-finite-BPX-minimum-norm-coefficient-solution');
  assert.equal(v.certificate?.minimumNormEstablished, true);
  const bad = structuredClone(p);
  bad.certificate!.levels[0]!.unscaledCoefficients[0] = {
    ...bad.certificate!.levels[0]!.unscaledCoefficients[0]!,
    realNumerator: '100',
  };
  assert.equal(verifyFiniteBpxMinimumNormSolution(r, bad).status, 'proof-mismatch');
});
