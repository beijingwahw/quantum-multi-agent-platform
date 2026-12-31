import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFiniteFrohlichPolaronLlpMpo } from '../src/research/finite-frohlich-polaron-llp-mpo.js';
import { certifyFiniteFrohlichPolaronLlpDenseAudit } from '../src/research/finite-frohlich-polaron-llp-dense-audit.js';
import { certifyFiniteFrohlichPolaronLlpOperatorRank } from '../src/research/finite-frohlich-polaron-llp-operator-rank.js';
import { compileFiniteFrohlichOperatorResourceArtifact } from '../src/core/qpu/finite-frohlich-operator-resource-artifact.js';
import { verifyFiniteFrohlichOperatorResourceArtifact } from '../src/core/qpu/finite-frohlich-operator-resource-artifact-replay.js';
const f = (n: number) => ({ numerator: n, denominator: 1 }),
  z = (n: number) => ({ realNumerator: n, imaginaryNumerator: 1, denominator: 1 });
test('independent boundary and rank-slot replay rejects false admission of unmaterialized compression', () => {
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
    rankProof = certifyFiniteFrohlichPolaronLlpOperatorRank(rankRequest),
    r = {
      rankRequest,
      rankProof,
      maximumVirtualBond: 2,
      maximumSparseLocalEntries: 100,
      maximumDenseOperatorScalarSlots: 72,
    },
    p = compileFiniteFrohlichOperatorResourceArtifact(r);
  assert.equal(
    verifyFiniteFrohlichOperatorResourceArtifact(r, p).status,
    'verified-finite-Frohlich-operator-resource-artifact',
  );
  assert.ok(p.certificate);
  assert.equal(
    verifyFiniteFrohlichOperatorResourceArtifact(r, {
      ...p,
      certificate: { ...p.certificate, decision: 'admit-concrete-audited-sparse-MPO' },
    }).status,
    'proof-mismatch',
  );
});
