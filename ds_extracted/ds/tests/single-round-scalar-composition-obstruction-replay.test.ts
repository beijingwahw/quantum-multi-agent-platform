import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifySingleRoundScalarCompositionObstruction } from '../src/research/single-round-scalar-composition-obstruction.js';
import { verifySingleRoundScalarCompositionObstruction } from '../src/research/single-round-scalar-composition-obstruction-replay.js';
const r = {
  oneRoundEntanglementInfidelity: { numerator: 1, denominator: 100 },
  twoRoundInfidelityBudget: { numerator: 3, denominator: 100 },
  maxIntegerBits: 128,
};
test('Pauli-transfer trace independently confirms scalar composition nonidentifiability and rejects inferred two-round rate', () => {
  const p = certifySingleRoundScalarCompositionObstruction(r),
    v = verifySingleRoundScalarCompositionObstruction(r, p);
  assert.equal(v.status, 'verified-single-round-scalar-composition-obstruction');
  assert.equal(v.certificate?.budgetDecisionNonidentifiabilityEstablished, true);
  const bad = structuredClone(p);
  bad.certificate!.rows[0]!.budgetMet = true;
  assert.equal(verifySingleRoundScalarCompositionObstruction(r, bad).status, 'proof-mismatch');
});
