import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFiniteFrohlichPolaronLlpMpo } from '../src/research/finite-frohlich-polaron-llp-mpo.js';
import { certifyFiniteFrohlichPolaronLlpDenseAudit } from '../src/research/finite-frohlich-polaron-llp-dense-audit.js';
import { verifyFiniteFrohlichPolaronLlpDenseAudit } from '../src/research/finite-frohlich-polaron-llp-dense-audit-replay.js';
const f = (n: number, d = 1) => ({ numerator: n, denominator: d }),
  z = (n: number, d = 1, im = 0) => ({ realNumerator: n, imaginaryNumerator: im, denominator: d });
test('reverse contraction independently verifies the exact weighted matrix; altered digest rejected', () => {
  const mpoRequest = {
    momenta: [
      [f(1), f(0)],
      [f(0), f(2)],
    ],
    phononEnergies: [f(1), f(2)],
    couplings: [z(1, 2, 3), z(-1, 3, 1)],
    localOccupationCutoffs: [2, 3],
    totalMomentum: [f(1), f(1)],
    impurityMass: f(2),
    maxModes: 10,
    maxIntegerBits: 128,
  };
  const mpoProof = compileFiniteFrohlichPolaronLlpMpo(mpoRequest),
    r = { mpoRequest, mpoProof, maxMatrixElements: 144 },
    p = certifyFiniteFrohlichPolaronLlpDenseAudit(r);
  assert.equal(
    verifyFiniteFrohlichPolaronLlpDenseAudit(r, p).status,
    'verified-finite-Frohlich-LLP-dense-audit',
  );
  assert.ok(p.certificate);
  assert.equal(
    verifyFiniteFrohlichPolaronLlpDenseAudit(r, {
      ...p,
      certificate: { ...p.certificate, orderedMatrixElementDigest: '0'.repeat(64) },
    }).status,
    'proof-mismatch',
  );
});
