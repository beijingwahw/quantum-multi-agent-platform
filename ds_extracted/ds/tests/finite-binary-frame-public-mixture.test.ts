import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeFiniteBinaryFramePublicMixture } from '../src/research/finite-binary-frame-public-mixture.js';
const law = {
    senderRecords: ['a', 'b', 'c'],
    receiverRecords: ['x'],
    denominator: '3',
    atoms: [
      { sender: 'a', receiver: 'x', hiddenBit: 0 as const, numerator: '1' },
      { sender: 'b', receiver: 'x', hiddenBit: 1 as const, numerator: '1' },
      { sender: 'c', receiver: 'x', hiddenBit: 0 as const, numerator: '1' },
    ],
    maxIntegerBits: 100,
  },
  r = {
    law,
    coverage: { numerator: '1', denominator: '2' },
    bitBudget: 1,
    maxEncoderEvaluations: 10,
    maxTotalPosteriorWork: 100,
    maxCurvePoints: 100,
  };
test('public mixture lower hull achieves exact coverage and cannot worsen deterministic encoder optimum', () => {
  const p = optimizeFiniteBinaryFramePublicMixture(r);
  assert.equal(p.status, 'certified-optimal-finite-public-coin-mixture');
  assert.deepEqual(p.certificate?.coverage, { numerator: '1', denominator: '2' });
  assert.deepEqual(p.certificate?.selectiveRisk, { numerator: '0', denominator: '1' });
  assert.equal(p.certificate?.optimalOverFiniteOneWayPublicCoinMixtures, true);
  assert.equal(
    optimizeFiniteBinaryFramePublicMixture({ ...r, maxCurvePoints: 1 }).status,
    'curve-point-budget-exhausted',
  );
});
