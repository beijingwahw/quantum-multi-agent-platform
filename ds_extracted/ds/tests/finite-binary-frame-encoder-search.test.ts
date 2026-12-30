import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchFiniteBinaryFrameEncoders } from '../src/research/finite-binary-frame-encoder-search.js';
const law = {
    senderRecords: ['0', '1'],
    receiverRecords: ['0', '1'],
    denominator: '4',
    atoms: [
      { sender: '0', receiver: '0', hiddenBit: 0 as const, numerator: '1' },
      { sender: '0', receiver: '1', hiddenBit: 1 as const, numerator: '1' },
      { sender: '1', receiver: '0', hiddenBit: 1 as const, numerator: '1' },
      { sender: '1', receiver: '1', hiddenBit: 0 as const, numerator: '1' },
    ],
    maxIntegerBits: 100,
  },
  r = {
    law,
    coverage: { numerator: '1', denominator: '1' },
    bitBudget: 1,
    maxEncoderEvaluations: 10,
    maxTotalPosteriorWork: 100,
  };
test('exact complete unlabeled deterministic encoder census finds one-bit hidden XOR optimum and budget withholding', () => {
  const p = searchFiniteBinaryFrameEncoders(r);
  assert.equal(p.certificate?.completePartitions, 2);
  assert.deepEqual(p.certificate?.selectedMessages, [0, 1]);
  assert.deepEqual(p.certificate?.selectedRisk, { numerator: '0', denominator: '1' });
  assert.equal(
    searchFiniteBinaryFrameEncoders({ ...r, maxEncoderEvaluations: 1 }).status,
    'encoder-partition-budget-exhausted',
  );
  assert.equal(p.certificate?.randomizedEncoderMixtureOptimalityEstablished, false);
});
