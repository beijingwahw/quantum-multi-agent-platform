import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateFiniteSelectiveBinaryFrameDecoder } from '../src/research/finite-selective-binary-frame-decoder.js';
const coverage = { numerator: '1', denominator: '1' },
  law = {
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
  };
test('one transmitted bit recovers exact hidden XOR while zero bits has fair risk', () => {
  const a = evaluateFiniteSelectiveBinaryFrameDecoder({
    law,
    encoder: [
      { sender: '0', message: 0 },
      { sender: '1', message: 1 },
    ],
    bitBudget: 1,
    coverage,
  });
  assert.deepEqual(a.certificate.selectiveRisk, { numerator: '0', denominator: '1' });
  const b = evaluateFiniteSelectiveBinaryFrameDecoder({
    law,
    encoder: [
      { sender: '0', message: 0 },
      { sender: '1', message: 0 },
    ],
    bitBudget: 0,
    coverage,
  });
  assert.deepEqual(b.certificate.selectiveRisk, { numerator: '1', denominator: '2' });
});
test('exact acceptance at a fractional high-confidence group and subsequent error boundary', () => {
  const l = {
    senderRecords: ['s'],
    receiverRecords: ['good', 'bad'],
    denominator: '10',
    atoms: [
      { sender: 's', receiver: 'good', hiddenBit: 0 as const, numerator: '6' },
      { sender: 's', receiver: 'bad', hiddenBit: 0 as const, numerator: '2' },
      { sender: 's', receiver: 'bad', hiddenBit: 1 as const, numerator: '2' },
    ],
    maxIntegerBits: 100,
  };
  const p = evaluateFiniteSelectiveBinaryFrameDecoder({
    law: l,
    encoder: [{ sender: 's', message: 0 }],
    bitBudget: 0,
    coverage: { numerator: '4', denominator: '5' },
  });
  assert.deepEqual(p.certificate.selectiveRisk, { numerator: '1', denominator: '8' });
  assert.deepEqual(p.certificate.rows[1]?.acceptance, { numerator: '1', denominator: '2' });
});
