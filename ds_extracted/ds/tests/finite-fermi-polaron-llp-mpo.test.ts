import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFiniteFermiPolaronLlpMpo } from '../src/research/finite-fermi-polaron-llp-mpo.js';
const f = (n: number, d = 1) => ({ numerator: n, denominator: d });
test('exact finite two-dimensional Fermi LLP Hamiltonian uses six sparse virtual channels independent of mode count', () => {
  const r = {
    momenta: [
      [f(1), f(0)],
      [f(-1), f(2)],
      [f(0), f(-1)],
    ],
    bathDispersions: [f(1, 2), f(5, 2), f(1, 2)],
    totalMomentum: [f(1), f(0)],
    impurityMass: f(2),
    contactAmplitude: f(-1, 4),
    maxModes: 10,
    maxIntegerBits: 128,
  };
  const p = compileFiniteFermiPolaronLlpMpo(r);
  assert.equal(p.status, 'compiled-finite-Fermi-polaron-LLP-MPO');
  assert.equal(p.certificate?.virtualBondDimension, 6);
  assert.equal(p.certificate?.sites.length, 3);
  assert.deepEqual(p.certificate?.scalarEnergyOffset, { numerator: '1', denominator: '4' });
  assert.equal(p.certificate?.stateBondDimensionBoundEstablished, false);
});
