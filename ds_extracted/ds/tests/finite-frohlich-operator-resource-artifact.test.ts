import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFiniteFrohlichPolaronLlpMpo } from '../src/research/finite-frohlich-polaron-llp-mpo.js';
import { certifyFiniteFrohlichPolaronLlpDenseAudit } from '../src/research/finite-frohlich-polaron-llp-dense-audit.js';
import { certifyFiniteFrohlichPolaronLlpOperatorRank } from '../src/research/finite-frohlich-polaron-llp-operator-rank.js';
import { compileFiniteFrohlichOperatorResourceArtifact } from '../src/core/qpu/finite-frohlich-operator-resource-artifact.js';
const f = (n: number) => ({ numerator: n, denominator: 1 }),
  z = (n: number) => ({ realNumerator: n, imaginaryNumerator: 1, denominator: 1 });
test('rank-optimal symbol counts are not treated as a concrete MPO admission', () => {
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
      maximumVirtualBond: 4,
      maximumSparseLocalEntries: 100,
      maximumDenseOperatorScalarSlots: 72,
    },
    p = compileFiniteFrohlichOperatorResourceArtifact(r);
  assert.equal(p.certificate?.decision, 'admit-concrete-audited-sparse-MPO');
  assert.equal(p.certificate?.metrics.concreteDenseOperatorScalarSlots, 72);
  assert.equal(p.certificate?.metrics.hypotheticalRankOptimalDenseOperatorScalarSlots, 36);
  assert.equal(
    compileFiniteFrohlichOperatorResourceArtifact({ ...r, maximumVirtualBond: 2 }).certificate
      ?.decision,
    'withhold-unmaterialized-exact-compression',
  );
  assert.equal(
    compileFiniteFrohlichOperatorResourceArtifact({ ...r, maximumVirtualBond: 1 }).certificate
      ?.decision,
    'withhold-declared-operator-caps',
  );
});
