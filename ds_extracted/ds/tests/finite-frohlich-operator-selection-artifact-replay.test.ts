import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFiniteFrohlichPolaronLlpMpo } from '../src/research/finite-frohlich-polaron-llp-mpo.js';
import { certifyFiniteFrohlichPolaronLlpDenseAudit } from '../src/research/finite-frohlich-polaron-llp-dense-audit.js';
import { certifyFiniteFrohlichPolaronLlpOperatorRank } from '../src/research/finite-frohlich-polaron-llp-operator-rank.js';
import { compileFiniteFrohlichOperatorSelectionArtifact } from '../src/core/qpu/finite-frohlich-operator-selection-artifact.js';
import { verifyFiniteFrohlichOperatorSelectionArtifact } from '../src/core/qpu/finite-frohlich-operator-selection-artifact-replay.js';
const f = (n: number) => ({ numerator: n, denominator: 1 }),
  z = (n: number) => ({ realNumerator: n, imaginaryNumerator: 1, denominator: 1 });
test('independent selection replay cannot admit missing concrete compression', () => {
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
  const r = {
      rankRequest,
      rankProof,
      maximumVirtualBond: 2,
      maximumSparseLocalEntries: 100,
      maximumDenseOperatorScalarSlots: 36,
    },
    p = compileFiniteFrohlichOperatorSelectionArtifact(r);
  assert.equal(
    verifyFiniteFrohlichOperatorSelectionArtifact(r, p).status,
    'verified-finite-Frohlich-operator-selection',
  );
  assert.ok(p.certificate);
  assert.equal(
    verifyFiniteFrohlichOperatorSelectionArtifact(r, {
      ...p,
      certificate: { ...p.certificate, compressionProof: null },
    }).status,
    'proof-mismatch',
  );
});
