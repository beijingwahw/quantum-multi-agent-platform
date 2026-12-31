import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFiniteFrohlichPolaronLlpMpo } from '../src/research/finite-frohlich-polaron-llp-mpo.js';
import { verifyFiniteFrohlichPolaronLlpMpo } from '../src/research/finite-frohlich-polaron-llp-mpo-replay.js';
const f = (n: number, d = 1) => ({ numerator: n, denominator: d }),
  z = (n: number, d = 1, im = 0) => ({ realNumerator: n, imaginaryNumerator: im, denominator: d });
test('independent recoil, conjugate vertices and factorial metric proof rejects altered local metric', () => {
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
  const p = compileFiniteFrohlichPolaronLlpMpo(r),
    v = verifyFiniteFrohlichPolaronLlpMpo(r, p);
  assert.equal(v.status, 'verified-finite-Frohlich-LLP-MPO');
  assert.equal(v.certificate?.factorialBasisMetricVerified, true);
  const bad = structuredClone(p);
  bad.certificate!.sites[0]!.basisMetricDiagonal[2] = '1';
  assert.equal(verifyFiniteFrohlichPolaronLlpMpo(r, bad).status, 'proof-mismatch');
});
