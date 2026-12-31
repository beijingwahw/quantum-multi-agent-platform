import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyDeclaredLogicalZCompositionRisk } from '../src/research/declared-logical-z-composition-risk.js';
import { verifyDeclaredLogicalZCompositionRisk } from '../src/research/declared-logical-z-composition-risk-replay.js';
const f = (n: number, d = 1) => ({ numerator: n, denominator: d });
const r = {
  maxIntegerBits: 512,
  infidelityBudget: f(1, 10),
  model: 'coherent-common-angle-Z' as const,
  oneRoundInfidelity: f(1, 100),
  signs: [1, 1, -1, 1, 1] as const,
};
test('symbolic rotation replay matches higher-round Chebyshev result and rejects scalar-only promotion', () => {
  const p = certifyDeclaredLogicalZCompositionRisk(r),
    v = verifyDeclaredLogicalZCompositionRisk(r, p);
  assert.equal(v.status, 'verified-declared-logical-Z-composition-risk');
  assert.deepEqual(v.certificate?.entanglementInfidelity, p.certificate?.entanglementInfidelity);
  assert.equal(
    verifyDeclaredLogicalZCompositionRisk({ ...r, model: 'scalar-only', rounds: 5 }, p).status,
    'proof-mismatch',
  );
  const stochastic = {
    maxIntegerBits: 512,
    infidelityBudget: f(1, 10),
    model: 'independent-stochastic-Z' as const,
    errorProbabilities: [f(1, 100), f(1, 20), f(1, 10)],
  };
  const q = certifyDeclaredLogicalZCompositionRisk(stochastic);
  assert.equal(
    verifyDeclaredLogicalZCompositionRisk(stochastic, q).status,
    'verified-declared-logical-Z-composition-risk',
  );
});
