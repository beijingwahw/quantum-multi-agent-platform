import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFiniteFrohlichPolaronLlpMpo } from '../src/research/finite-frohlich-polaron-llp-mpo.js';
import { certifyFiniteFrohlichPolaronLlpDenseAudit } from '../src/research/finite-frohlich-polaron-llp-dense-audit.js';
import { certifyFiniteFrohlichPolaronLlpOperatorRank } from '../src/research/finite-frohlich-polaron-llp-operator-rank.js';
const f = (n: number) => ({ numerator: n, denominator: 1 }),
  z = (n: number) => ({ realNumerator: n, imaginaryNumerator: 1, denominator: 1 });
test('orthogonal recoil yields rank two, parallel momentum adds one independent cross channel', () => {
  for (const [k, expected] of [
    [0, 2],
    [1, 3],
  ] as const) {
    const mpoRequest = {
      momenta: [
        [f(1), f(0)],
        [f(k), f(1)],
      ],
      phononEnergies: [f(1), f(1)],
      couplings: [z(1), z(2)],
      localOccupationCutoffs: [2, 2],
      totalMomentum: [f(0), f(0)],
      impurityMass: f(2),
      maxModes: 4,
      maxIntegerBits: 128,
    };
    const mpoProof = compileFiniteFrohlichPolaronLlpMpo(mpoRequest),
      denseRequest = { mpoRequest, mpoProof, maxMatrixElements: 81 },
      denseProof = certifyFiniteFrohlichPolaronLlpDenseAudit(denseRequest);
    const p = certifyFiniteFrohlichPolaronLlpOperatorRank({ denseRequest, denseProof });
    assert.equal(p.status, 'certified-finite-Frohlich-LLP-operator-ranks');
    assert.equal(p.certificate?.maximumInternalOperatorSchmidtRank, expected);
    assert.equal(p.certificate?.constructedMpoVirtualDimension, 4);
  }
});
