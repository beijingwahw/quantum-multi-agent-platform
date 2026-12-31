import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFiniteFrohlichPolaronLlpMpo } from '../src/research/finite-frohlich-polaron-llp-mpo.js';
import { certifyFiniteFrohlichPolaronLlpDenseAudit } from '../src/research/finite-frohlich-polaron-llp-dense-audit.js';
const f = (n: number, d = 1) => ({ numerator: n, denominator: d }),
  z = (n: number, d = 1, im = 0) => ({ realNumerator: n, imaginaryNumerator: im, denominator: d });
test('all 144 finite weighted bosonic Fock operator entries match exact complex LLP action and metric Hermiticity', () => {
  const mpoRequest = {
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
  const mpoProof = compileFiniteFrohlichPolaronLlpMpo(mpoRequest),
    p = certifyFiniteFrohlichPolaronLlpDenseAudit({ mpoRequest, mpoProof, maxMatrixElements: 144 });
  assert.equal(p.status, 'certified-finite-Frohlich-LLP-dense-audit');
  assert.equal(p.certificate?.matrixElements, 144);
  assert.equal(p.certificate?.factorialMetricHermiticityEstablished, true);
});
