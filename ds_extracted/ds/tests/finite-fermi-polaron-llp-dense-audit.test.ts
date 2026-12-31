import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFiniteFermiPolaronLlpMpo } from '../src/research/finite-fermi-polaron-llp-mpo.js';
import { certifyFiniteFermiPolaronLlpDenseAudit } from '../src/research/finite-fermi-polaron-llp-dense-audit.js';
const f = (n: number, d = 1) => ({ numerator: n, denominator: d });
test('exact sparse virtual MPO contraction matches every physical Fock element including fermion parity signs', () => {
  const mpoRequest = {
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
    },
    mpoProof = compileFiniteFermiPolaronLlpMpo(mpoRequest);
  const p = certifyFiniteFermiPolaronLlpDenseAudit({ mpoRequest, mpoProof, maxMatrixElements: 64 });
  assert.equal(p.status, 'certified-finite-Fermi-LLP-dense-audit');
  assert.equal(p.certificate?.matrixElements, 64);
  assert.equal(p.certificate?.nonzeroOffDiagonalElements, 12);
});
