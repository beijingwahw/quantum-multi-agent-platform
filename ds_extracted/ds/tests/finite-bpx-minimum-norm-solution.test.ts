import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteBpxDiscreteSpectralBracket } from '../src/research/finite-bpx-discrete-spectral-bracket.js';
import { certifyFiniteBpxMinimumNormSolution } from '../src/research/finite-bpx-minimum-norm-solution.js';
const z = (n: number, d = 1) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: d }),
  f = (n: number, d = 1) => ({ numerator: n, denominator: d });
test('exact minimum-norm multilevel coefficient state reconstructs fine Poisson solution, including rational squared scale', () => {
  const spectralRequest = {
      spatialDimension: 1,
      finestLevel: 2,
      maxFineNodes: 3,
      maxIntegerBits: 128,
      lambdaLower: f(2),
      lambdaUpper: f(4),
    },
    spectralProof = certifyFiniteBpxDiscreteSpectralBracket(spectralRequest);
  const p = certifyFiniteBpxMinimumNormSolution({
    spectralRequest,
    spectralProof,
    rhs: [z(1), z(0), z(1)],
  });
  assert.equal(p.status, 'certified-finite-BPX-minimum-norm-coefficient-solution');
  assert.deepEqual(p.certificate?.fineSolution, [
    { realNumerator: '1', imaginaryNumerator: '0', denominator: '1' },
    { realNumerator: '1', imaginaryNumerator: '0', denominator: '1' },
    { realNumerator: '1', imaginaryNumerator: '0', denominator: '1' },
  ]);
  assert.equal(p.certificate?.minimumNormEstablished, true);
  assert.equal(p.certificate?.quantumStatePrepared, false);
});
