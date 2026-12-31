import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifySingleRoundScalarCompositionObstruction } from '../src/research/single-round-scalar-composition-obstruction.js';
const f = (n: number, d = 1) => ({ numerator: n, denominator: d });
test('same one percent infidelity gives 3.96%, 0%, and 1.98% two-round loss, flipping three percent budget choice', () => {
  const p = certifySingleRoundScalarCompositionObstruction({
    oneRoundEntanglementInfidelity: f(1, 100),
    twoRoundInfidelityBudget: f(3, 100),
    maxIntegerBits: 128,
  });
  assert.deepEqual(
    p.certificate?.rows.map((x) => x.twoRoundEntanglementInfidelity),
    [
      { numerator: '99', denominator: '2500' },
      { numerator: '0', denominator: '1' },
      { numerator: '99', denominator: '5000' },
    ],
  );
  assert.deepEqual(
    p.certificate?.rows.map((x) => x.budgetMet),
    [false, true, true],
  );
  assert.equal(p.certificate?.budgetDecisionNonidentifiabilityEstablished, true);
  assert.equal(p.certificate?.repeatedEncodedFaultToleranceEstablished, false);
});
