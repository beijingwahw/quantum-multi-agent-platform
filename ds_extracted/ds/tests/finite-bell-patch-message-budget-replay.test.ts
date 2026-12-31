import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteBellPatchMessageBudget } from '../src/research/finite-bell-patch-message-budget-certificate.js';
import { verifyFiniteBellPatchMessageBudget } from '../src/research/finite-bell-patch-message-budget-replay.js';
test('independent complete finite message budget proof reproduces b*=2, rejects forged lower bound', () => {
  const r = {
      patch: {
        width: 3,
        height: 3,
        ownership: 'bell-shared' as const,
        bitFlip: { numerator: '1', denominator: '10' },
        maxFaultShareEvaluations: 100_000,
        maxIntegerBits: 256,
      },
      coverage: { numerator: '9', denominator: '10' },
      riskTarget: { numerator: '1', denominator: '8' },
      supportingSlope: { numerator: '658157', denominator: '1528730' },
      maxMasks: 32768,
      maxCellEvaluations: 2_000_000,
      maxAttainmentChecks: 128,
    },
    p = certifyFiniteBellPatchMessageBudget(r),
    a = verifyFiniteBellPatchMessageBudget(r, p, 100_000, 2_000_000);
  assert.equal(a.status, 'verified-finite-Bell-message-budget-certificate');
  assert.equal(a.certificate?.exactMinimumBits, 2);
  const q = structuredClone(p);
  if (!q.certificate) throw new Error('missing proof');
  q.certificate.lowerBoundBits = 0;
  assert.equal(
    verifyFiniteBellPatchMessageBudget(r, q, 100_000, 2_000_000).status,
    'proof-mismatch',
  );
});
