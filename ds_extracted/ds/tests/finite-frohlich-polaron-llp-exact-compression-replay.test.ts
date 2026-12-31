import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFiniteFrohlichPolaronLlpMpo } from '../src/research/finite-frohlich-polaron-llp-mpo.js';
import { certifyFiniteFrohlichPolaronLlpDenseAudit } from '../src/research/finite-frohlich-polaron-llp-dense-audit.js';
import { certifyFiniteFrohlichPolaronLlpOperatorRank } from '../src/research/finite-frohlich-polaron-llp-operator-rank.js';
import { compileFiniteFrohlichPolaronLlpExactCompression } from '../src/research/finite-frohlich-polaron-llp-exact-compression.js';
import { verifyFiniteFrohlichPolaronLlpExactCompression } from '../src/research/finite-frohlich-polaron-llp-exact-compression-replay.js';
const f = (n: number) => ({ numerator: n, denominator: 1 }),
  z = (n: number) => ({ realNumerator: n, imaginaryNumerator: 1, denominator: 1 });
test('independent reverse contraction verifies every factorized element and rejects a modified coefficient', () => {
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
    denseProof = certifyFiniteFrohlichPolaronLlpDenseAudit(denseRequest),
    rankRequest = { denseRequest, denseProof },
    rankProof = certifyFiniteFrohlichPolaronLlpOperatorRank(rankRequest);
  const r = { rankRequest, rankProof, maximumDenseScalarSlots: 100, maximumSparseEntries: 100 },
    p = compileFiniteFrohlichPolaronLlpExactCompression(r);
  assert.equal(
    verifyFiniteFrohlichPolaronLlpExactCompression(r, p).status,
    'verified-finite-Frohlich-LLP-exact-compression',
  );
  assert.ok(p.certificate);
  const first = p.certificate.factors[0]!,
    entry = first.entries[0]!;
  const modified = {
    ...p,
    certificate: {
      ...p.certificate,
      factors: [
        {
          ...first,
          entries: [
            { ...entry, coefficient: { realNumerator: 3, imaginaryNumerator: 2, denominator: 1 } },
            ...first.entries.slice(1),
          ],
        },
        ...p.certificate.factors.slice(1),
      ],
    },
  };
  assert.equal(
    verifyFiniteFrohlichPolaronLlpExactCompression(r, modified).status,
    'proof-mismatch',
  );
});
