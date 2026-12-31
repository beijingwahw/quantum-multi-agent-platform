import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchFiniteBinaryFrameEncoders } from '../src/research/finite-binary-frame-encoder-search.js';
import { verifyFiniteBinaryFrameEncoderSearch } from '../src/research/finite-binary-frame-encoder-search-replay.js';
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
    coverage: { numerator: '1', denominator: '1' },
    bitBudget: 1,
    maxEncoderEvaluations: 10,
    maxTotalPosteriorWork: 100,
  };
test('independent subset-block partition enumeration verifies all four one-bit partitions and rejects forged selection', () => {
  const p = searchFiniteBinaryFrameEncoders(r);
  assert.equal(p.certificate?.completePartitions, 4);
  assert.equal(
    verifyFiniteBinaryFrameEncoderSearch(r, p, 100).status,
    'verified-complete-deterministic-one-way-encoder-minimum',
  );
  assert.equal(
    verifyFiniteBinaryFrameEncoderSearch(r, p, 1).status,
    'subset-branch-replay-budget-exhausted',
  );
  const q = structuredClone(p);
  if (!q.certificate) throw new Error('missing proof');
  q.certificate.selectedMessages = [0, 0, 0];
  assert.equal(verifyFiniteBinaryFrameEncoderSearch(r, q, 100).status, 'proof-mismatch');
});
