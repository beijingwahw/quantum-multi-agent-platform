import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFiniteFermiPolaronLlpMpo } from '../src/research/finite-fermi-polaron-llp-mpo.js';
import { certifyFiniteFermiPolaronLlpDenseAudit } from '../src/research/finite-fermi-polaron-llp-dense-audit.js';
import { verifyFiniteFermiPolaronLlpDenseAudit } from '../src/research/finite-fermi-polaron-llp-dense-audit-replay.js';
const f = (n: number, d = 1) => ({ numerator: n, denominator: d });
test('independent reverse MPO contraction and fermionic operator action reproduce exact Fock matrix digest', () => {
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
  const r = { mpoRequest, mpoProof, maxMatrixElements: 64 },
    p = certifyFiniteFermiPolaronLlpDenseAudit(r),
    v = verifyFiniteFermiPolaronLlpDenseAudit(r, p);
  assert.equal(v.status, 'verified-finite-Fermi-LLP-dense-audit');
  assert.equal(v.certificate?.nonzeroOffDiagonalElements, 12);
  const bad = structuredClone(p);
  bad.certificate!.orderedMatrixElementDigest = '0';
  assert.equal(verifyFiniteFermiPolaronLlpDenseAudit(r, bad).status, 'proof-mismatch');
});
