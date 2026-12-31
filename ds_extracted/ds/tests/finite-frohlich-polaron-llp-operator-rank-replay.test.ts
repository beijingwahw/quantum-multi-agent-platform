import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFiniteFrohlichPolaronLlpMpo } from '../src/research/finite-frohlich-polaron-llp-mpo.js';
import { certifyFiniteFrohlichPolaronLlpDenseAudit } from '../src/research/finite-frohlich-polaron-llp-dense-audit.js';
import { certifyFiniteFrohlichPolaronLlpOperatorRank } from '../src/research/finite-frohlich-polaron-llp-operator-rank.js';
import { verifyFiniteFrohlichPolaronLlpOperatorRank } from '../src/research/finite-frohlich-polaron-llp-operator-rank-replay.js';
const f = (n: number) => ({ numerator: n, denominator: 1 }),
  z = (n: number) => ({ realNumerator: n, imaginaryNumerator: 1, denominator: 1 });
test('fraction-free column basis replay verifies both cuts of a three-mode projected MPO', () => {
  const mpoRequest = {
    momenta: [
      [f(1), f(0)],
      [f(1), f(1)],
      [f(0), f(1)],
    ],
    phononEnergies: [f(1), f(1), f(2)],
    couplings: [z(1), z(2), z(-1)],
    localOccupationCutoffs: [1, 1, 1],
    totalMomentum: [f(0), f(0)],
    impurityMass: f(2),
    maxModes: 4,
    maxIntegerBits: 256,
  };
  const mpoProof = compileFiniteFrohlichPolaronLlpMpo(mpoRequest),
    denseRequest = { mpoRequest, mpoProof, maxMatrixElements: 64 },
    denseProof = certifyFiniteFrohlichPolaronLlpDenseAudit(denseRequest);
  const r = { denseRequest, denseProof },
    p = certifyFiniteFrohlichPolaronLlpOperatorRank(r);
  assert.equal(
    verifyFiniteFrohlichPolaronLlpOperatorRank(r, p).status,
    'verified-finite-Frohlich-LLP-operator-ranks',
  );
  assert.ok(p.certificate);
  assert.equal(
    verifyFiniteFrohlichPolaronLlpOperatorRank(r, {
      ...p,
      certificate: { ...p.certificate, maximumInternalOperatorSchmidtRank: 0 },
    }).status,
    'proof-mismatch',
  );
});
