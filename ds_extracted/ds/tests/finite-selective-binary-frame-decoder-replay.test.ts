import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateFiniteSelectiveBinaryFrameDecoder } from '../src/research/finite-selective-binary-frame-decoder.js';
import { verifyFiniteSelectiveBinaryFrameDecoder } from '../src/research/finite-selective-binary-frame-decoder-replay.js';
const law = {
    senderRecords: ['s'],
    receiverRecords: ['good', 'bad'],
    denominator: '10',
    atoms: [
      { sender: 's', receiver: 'good', hiddenBit: 0 as const, numerator: '6' },
      { sender: 's', receiver: 'bad', hiddenBit: 0 as const, numerator: '2' },
      { sender: 's', receiver: 'bad', hiddenBit: 1 as const, numerator: '2' },
    ],
    maxIntegerBits: 100,
  },
  r = {
    law,
    encoder: [{ sender: 's', message: 0 }],
    bitBudget: 0,
    coverage: { numerator: '4', denominator: '5' },
  };
test('independent exact Bayes exchange replay rejects a worse acceptance allocation at the same coverage', () => {
  const p = evaluateFiniteSelectiveBinaryFrameDecoder(r);
  assert.equal(
    verifyFiniteSelectiveBinaryFrameDecoder(r, p).status,
    'verified-fixed-encoder-selective-Bayes-risk',
  );
  const q = structuredClone(p);
  q.certificate.rows[0]!.acceptance = { numerator: '2', denominator: '3' };
  q.certificate.rows[1]!.acceptance = { numerator: '1', denominator: '1' };
  assert.equal(verifyFiniteSelectiveBinaryFrameDecoder(r, q).status, 'proof-mismatch');
});
