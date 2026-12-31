import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectDecoderTicketPrecision,
  type DecoderTicketPrecisionRequest,
} from '../src/research/decoder-ticket-precision.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const r: DecoderTicketPrecisionRequest = {
  kind: 'binary',
  model: {
    contextId: 'dyadic-minimum',
    syndromeBits: 0,
    maxRationalBits: 128,
    groups: [
      {
        id: 'g',
        outcomes: [
          { id: 'A', syndrome: '', logical: 0, probability: f(2, 5) },
          { id: 'B', syndrome: '', logical: 1, probability: f(3, 5) },
        ],
      },
    ],
  },
  plans: [{ syndrome: '', prediction: 0, foundConfigurations: [['A'], ['B']] }],
  maxConfigurations: 4,
  minimumTicketBits: 1,
  maximumTicketBits: 8,
  maximumQuantizationLoss: f(1, 40),
};
test('certify first exact dyadic ticket resolution meeting declared rounding loss', () => {
  const result = selectDecoderTicketPrecision(r);
  assert.equal(result.status, 'certified-minimum');
  assert.equal(result.certificate?.ticketBits, 3);
  assert.deepEqual(
    result.certificate?.checked.map((x) => x.exactQuantizationLoss),
    [f(1, 10), f(1, 10), f(1, 40)],
  );
  assert.equal(
    selectDecoderTicketPrecision({ ...r, maximumTicketBits: 2 }).status,
    'no-admissible-precision-in-declared-range',
  );
  assert.equal(
    selectDecoderTicketPrecision({ ...r, maximumQuantizationLoss: f(0, 1) }).status,
    'no-admissible-precision-in-declared-range',
  );
  assert.throws(() => selectDecoderTicketPrecision({ ...r, minimumTicketBits: 10 }), /bounded/);
});
test('multi-sector precision uses overlap-safe masses and refuses unsupported exact budgets', () => {
  const multi: DecoderTicketPrecisionRequest = {
    ...r,
    kind: 'multi-sector',
    model: {
      contextId: r.model.contextId,
      syndromeBits: 0,
      logicalBits: 2,
      maxRationalBits: 128,
      groups: [
        {
          id: 'g',
          outcomes: [
            { id: 'A', syndrome: '', sector: '00', probability: f(2, 5) },
            { id: 'B', syndrome: '', sector: '01', probability: f(3, 5) },
          ],
        },
      ],
    },
    plans: [{ syndrome: '', prediction: '00', directions: [[['A'], ['B']], [['B']]] }],
  };
  const result = selectDecoderTicketPrecision(multi);
  assert.equal(result.status, 'certified-minimum');
  assert.equal(result.certificate?.ticketBits, 3);
  assert.equal(
    selectDecoderTicketPrecision({
      ...multi,
      model: { ...multi.model, maxRationalBits: 6 },
      maximumQuantizationLoss: f(0, 1),
    }).status,
    'rational-budget-exhausted',
  );
});
