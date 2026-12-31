import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyDeclaredLogicalZCompositionRisk } from '../src/research/declared-logical-z-composition-risk.js';
const f = (n: number, d = 1) => ({ numerator: n, denominator: d });
const base = { maxIntegerBits: 512, infidelityBudget: f(3, 100) };
test('explicit coherent and stochastic Z models yield different exact composition risk; scalar only is withheld', () => {
  assert.equal(
    certifyDeclaredLogicalZCompositionRisk({
      ...base,
      model: 'scalar-only',
      oneRoundInfidelity: f(1, 100),
      rounds: 2,
    }).status,
    'logical-composition-model-evidence-required',
  );
  const same = certifyDeclaredLogicalZCompositionRisk({
    ...base,
    model: 'coherent-common-angle-Z',
    oneRoundInfidelity: f(1, 100),
    signs: [1, 1],
  });
  const opposite = certifyDeclaredLogicalZCompositionRisk({
    ...base,
    model: 'coherent-common-angle-Z',
    oneRoundInfidelity: f(1, 100),
    signs: [1, -1],
  });
  const stochastic = certifyDeclaredLogicalZCompositionRisk({
    ...base,
    model: 'independent-stochastic-Z',
    errorProbabilities: [f(1, 100), f(1, 100)],
  });
  assert.deepEqual(same.certificate?.entanglementInfidelity, {
    numerator: '99',
    denominator: '2500',
  });
  assert.deepEqual(opposite.certificate?.entanglementInfidelity, {
    numerator: '0',
    denominator: '1',
  });
  assert.deepEqual(stochastic.certificate?.entanglementInfidelity, {
    numerator: '99',
    denominator: '5000',
  });
  assert.equal(same.certificate?.budgetMet, false);
});
