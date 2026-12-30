import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteRepeatedParityMessageBudget } from '../src/research/finite-repeated-parity-message-budget.js';
import { verifyFiniteRepeatedParityMessageBudget } from '../src/research/finite-repeated-parity-message-budget-replay.js';
test('independent closed-form repeated parity law and dual and packet replay reject forged packet', () => {
  const p = certifyFiniteRepeatedParityMessageBudget(),
    a = verifyFiniteRepeatedParityMessageBudget(p);
  assert.equal(a.status, 'verified-exact-repeated-parity-message-budget');
  assert.equal(a.certificate?.exactMinimumBits, 2);
  const q = structuredClone(p);
  if (!q.certificate) throw new Error('missing proof');
  q.certificate.twoBitRequest.encoder[0]!.message = 1;
  assert.equal(verifyFiniteRepeatedParityMessageBudget(q).status, 'proof-mismatch');
});
