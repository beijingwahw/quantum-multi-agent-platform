import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeFiniteBinaryFramePublicMixture } from '../src/research/finite-binary-frame-public-mixture.js';
import { verifyFiniteBinaryFramePublicMixture } from '../src/research/finite-binary-frame-public-mixture-replay.js';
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
test('independent complete supporting-line hull replay rejects forged risk or endpoint', () => {
  const p = optimizeFiniteBinaryFramePublicMixture(r);
  assert.equal(
    verifyFiniteBinaryFramePublicMixture(r, p, 100).status,
    'verified-complete-finite-public-coin-mixture-optimum',
  );
  const f = structuredClone(p);
  if (!f.certificate) throw new Error('missing certificate');
  f.certificate.selectiveRisk = { numerator: '1', denominator: '10' };
  assert.equal(verifyFiniteBinaryFramePublicMixture(r, f, 100).status, 'proof-mismatch');
});
