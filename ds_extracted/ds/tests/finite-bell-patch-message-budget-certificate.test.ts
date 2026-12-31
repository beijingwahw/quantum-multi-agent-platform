import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteBellPatchMessageBudget } from '../src/research/finite-bell-patch-message-budget-certificate.js';
test('reproduce paper finite b*=2 at p=1/10 coverage=9/10 risk threshold=1/8 including public randomness', () => {
  const p = certifyFiniteBellPatchMessageBudget({
    patch: {
      width: 3,
      height: 3,
      ownership: 'bell-shared',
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
  });
  assert.equal(p.status, 'certified-exact-minimum-finite-message-bits');
  assert.equal(p.certificate?.exactMinimumBits, 2);
  assert.equal(p.certificate?.oneWayPublicCoinModel, true);
  assert.equal(p.certificate?.interactiveProtocolsBounded, false);
});
