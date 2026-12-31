import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFiniteFrohlichPolaronLlpMpo } from '../src/research/finite-frohlich-polaron-llp-mpo.js';
import { certifyFiniteFrohlichPolaronLlpDenseAudit } from '../src/research/finite-frohlich-polaron-llp-dense-audit.js';
import { certifyFiniteFrohlichPolaronLlpOperatorRank } from '../src/research/finite-frohlich-polaron-llp-operator-rank.js';
import { compileFiniteFrohlichPolaronLlpExactCompression } from '../src/research/finite-frohlich-polaron-llp-exact-compression.js';
const f = (n: number) => ({ numerator: n, denominator: 1 }),
  z = (n: number) => ({ realNumerator: n, imaginaryNumerator: 1, denominator: 1 });
test('materialize rank-two tensors under 36 scalar slots, and withhold under 35', () => {
  const mpoRequest = {
    momenta: [
      [f(1), f(0)],
      [f(0), f(1)],
    ],
    phononEnergies: [f(1), f(1)],
    couplings: [z(1), z(2)],
    localOccupationCutoffs: [2, 2],
    totalMomentum: [f(0), f(0)],
    impurityMass: f(2),
    maxModes: 4,
    maxIntegerBits: 256,
  };
  const mpoProof = compileFiniteFrohlichPolaronLlpMpo(mpoRequest),
    denseRequest = { mpoRequest, mpoProof, maxMatrixElements: 81 },
    denseProof = certifyFiniteFrohlichPolaronLlpDenseAudit(denseRequest),
    rankRequest = { denseRequest, denseProof },
    rankProof = certifyFiniteFrohlichPolaronLlpOperatorRank(rankRequest);
  const r = { rankRequest, rankProof, maximumDenseScalarSlots: 36, maximumSparseEntries: 36 },
    p = compileFiniteFrohlichPolaronLlpExactCompression(r);
  assert.equal(p.status, 'compiled-finite-Frohlich-LLP-exact-compression');
  assert.deepEqual(p.certificate?.ranks, [1, 2, 1]);
  assert.equal(p.certificate?.denseOperatorScalarSlots, 36);
  assert.equal(
    compileFiniteFrohlichPolaronLlpExactCompression({ ...r, maximumDenseScalarSlots: 35 }).status,
    'Frohlich-exact-compression-dense-cap-withheld',
  );
});
