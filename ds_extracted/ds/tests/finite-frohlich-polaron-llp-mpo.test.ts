import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFiniteFrohlichPolaronLlpMpo } from '../src/research/finite-frohlich-polaron-llp-mpo.js';
const f = (n: number, d = 1) => ({ numerator: n, denominator: d }),
  z = (n: number, d = 1, im = 0) => ({ realNumerator: n, imaginaryNumerator: im, denominator: d });
test('two-dimensional Fröhlich LLP MPO uses four exact channels and factorial metric without rounded ladders', () => {
  const r = {
    momenta: [
      [f(1), f(0)],
      [f(0), f(1)],
    ],
    phononEnergies: [f(1), f(1)],
    couplings: [z(1, 2, 1), z(-1, 3)],
    localOccupationCutoffs: [2, 3],
    totalMomentum: [f(1), f(1)],
    impurityMass: f(2),
    maxModes: 10,
    maxIntegerBits: 128,
  };
  const p = compileFiniteFrohlichPolaronLlpMpo(r);
  assert.equal(p.status, 'compiled-finite-Frohlich-LLP-MPO');
  assert.equal(p.certificate?.virtualBondDimension, 4);
  assert.deepEqual(p.certificate?.sites[1]?.basisMetricDiagonal, ['1', '1', '2', '6']);
  assert.equal(p.certificate?.stateBondDimensionBoundEstablished, false);
});
