import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFiniteFrohlichPolaronLlpMpo } from '../src/research/finite-frohlich-polaron-llp-mpo.js';
import { certifyFiniteFrohlichPolaronLlpDenseAudit } from '../src/research/finite-frohlich-polaron-llp-dense-audit.js';
import { certifyFiniteFrohlichPolaronLlpOperatorRank } from '../src/research/finite-frohlich-polaron-llp-operator-rank.js';
import { compileFiniteFrohlichOperatorSelectionArtifact } from '../src/core/qpu/finite-frohlich-operator-selection-artifact.js';
const f = (n: number) => ({ numerator: n, denominator: 1 }),
  z = (n: number) => ({ realNumerator: n, imaginaryNumerator: 1, denominator: 1 });
test('core selection admits actual verified compressed tensors, but not under an impossible budget', () => {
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
  };
  const p = compileFiniteFrohlichOperatorSelectionArtifact(r);
  assert.equal(p.certificate?.decision, 'admit-materialized-exact-compressed-MPO');
  assert.equal(
    p.certificate?.independentCompressionReplay?.certificate?.denseOperatorScalarSlots,
    36,
  );
  assert.equal(
    compileFiniteFrohlichOperatorSelectionArtifact({ ...r, maximumDenseOperatorScalarSlots: 35 })
      .certificate?.decision,
    'withhold-no-verified-materialization-within-caps',
  );
  assert.equal(
    compileFiniteFrohlichOperatorSelectionArtifact({
      ...r,
      maximumVirtualBond: 4,
      maximumDenseOperatorScalarSlots: 72,
    }).certificate?.decision,
    'admit-original-audited-MPO',
  );
});
