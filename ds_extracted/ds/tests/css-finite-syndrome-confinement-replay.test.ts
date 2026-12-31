import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCssFiniteSyndromeConfinement } from '../src/research/css-finite-syndrome-confinement.js';
import { verifyCssFiniteSyndromeConfinement } from '../src/research/css-finite-syndrome-confinement-replay.js';
const r = {
  qubits: 2,
  xChecks: [],
  zChecks: ['11', '10'],
  scale: 2,
  maxSyndromeStates: 100,
  maxTransitions: 1000,
};
test('independent syndrome distance-label closure proves the full finite radius and coefficient', () => {
  const p = certifyCssFiniteSyndromeConfinement(r),
    v = verifyCssFiniteSyndromeConfinement(r, p, 100);
  assert.equal(v.status, 'verified-finite');
  assert.equal(v.certificate?.kappaNumerator, '2');
  assert.equal(verifyCssFiniteSyndromeConfinement(r, p, 1).status, 'label-replay-work-exhausted');
  const missing = structuredClone(p);
  if (missing.certificate === null) throw new Error('missing fixture');
  missing.certificate.population.pop();
  missing.certificate.syndromeStates--;
  assert.equal(verifyCssFiniteSyndromeConfinement(r, missing, 100).status, 'proof-mismatch');
  const wrong = structuredClone(p);
  if (wrong.certificate === null) throw new Error('missing fixture');
  wrong.certificate.population.find((x) => x.reducedWeight === 2)!.reducedWeight = 1;
  assert.equal(verifyCssFiniteSyndromeConfinement(r, wrong, 100).status, 'proof-mismatch');
});
