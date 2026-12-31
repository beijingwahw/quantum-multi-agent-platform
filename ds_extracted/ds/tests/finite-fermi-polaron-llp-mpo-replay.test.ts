import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFiniteFermiPolaronLlpMpo } from '../src/research/finite-fermi-polaron-llp-mpo.js';
import { verifyFiniteFermiPolaronLlpMpo } from '../src/research/finite-fermi-polaron-llp-mpo-replay.js';
const f = (n: number, d = 1) => ({ numerator: n, denominator: d });
test('independent virtual path contraction checks every finite LLP pair coefficient and detects changed transfer', () => {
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
  const p = compileFiniteFermiPolaronLlpMpo(r),
    v = verifyFiniteFermiPolaronLlpMpo(r, p);
  assert.equal(v.status, 'verified-finite-Fermi-polaron-LLP-MPO');
  assert.equal(v.certificate?.completePairCoefficientChecks, 3);
  const bad = structuredClone(p);
  bad.certificate!.sites[1]!.entries.find(
    (x) => x.operator === 'annihilate' && x.to === 5,
  )!.coefficient.numerator = '9';
  assert.equal(verifyFiniteFermiPolaronLlpMpo(r, bad).status, 'proof-mismatch');
});
