import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteRepeatedParityMessageBudget } from '../src/research/finite-repeated-parity-message-budget.js';
test('two-qubit repeated parity: exact one-bit converse and feasible two-bit count packet', () => {
  const r = certifyFiniteRepeatedParityMessageBudget();
  assert.equal(r.status, 'certified-exact-minimum-repeated-parity-message-bits');
  const c = r.certificate;
  assert.equal(c.exactMinimumBits, 2);
  assert.equal(c.oneBit.certificate?.masksEnumerated, 8);
  assert.deepEqual(c.twoBit.certificate.coverage, { numerator: '38419', denominator: '40960' });
  assert.deepEqual(c.twoBit.certificate.selectiveRisk, { numerator: '581', denominator: '76838' });
  assert.equal(c.interactiveProtocolsBounded, false);
});
