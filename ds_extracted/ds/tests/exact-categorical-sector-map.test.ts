import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyExactCategoricalSectorMap,
  type ExactCategoricalSectorMapRequest,
} from '../src/research/exact-categorical-sector-map.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const r: ExactCategoricalSectorMapRequest = {
  model: {
    contextId: 'dp-reference',
    syndromeBits: 1,
    logicalBits: 2,
    maxRationalBits: 128,
    groups: [
      {
        id: 'a',
        outcomes: [
          { id: 'I', syndrome: '0', sector: '00', probability: f(3, 4) },
          { id: 'X', syndrome: '1', sector: '01', probability: f(1, 4) },
        ],
      },
      {
        id: 'b',
        outcomes: [
          { id: 'I', syndrome: '0', sector: '00', probability: f(2, 3) },
          { id: 'Y', syndrome: '1', sector: '10', probability: f(1, 3) },
        ],
      },
    ],
  },
  predictions: [
    { syndrome: '0', sector: '00' },
    { syndrome: '1', sector: '01' },
  ],
  maxStates: 32,
  maxTransitions: 32,
};
test('exact categorical joint sector dynamic program merges XOR states and certifies actual MAP and decoder loss', () => {
  const e = certifyExactCategoricalSectorMap(r);
  assert.equal(e.status, 'certified');
  assert.ok(e.certificate);
  assert.deepEqual(e.certificate.exactOptimalLogicalFailure, f(1, 4));
  assert.deepEqual(e.certificate.exactDecoderLogicalFailure, f(1, 3));
  assert.deepEqual(e.certificate.exactAvoidableLogicalFailure, f(1, 12));
  assert.equal(e.certificate.transitions, 6);
  assert.equal(e.certificate.peakStates, 4);
  assert.equal(
    certifyExactCategoricalSectorMap({ ...r, maxStates: 2 }).status,
    'state-budget-exhausted',
  );
  assert.equal(
    certifyExactCategoricalSectorMap({ ...r, maxTransitions: 2 }).status,
    'transition-budget-exhausted',
  );
  assert.throws(
    () =>
      certifyExactCategoricalSectorMap({
        ...r,
        predictions: [r.predictions[0]!, r.predictions[0]!],
      }),
    /duplicate/,
  );
});
test('twenty identical independent syndrome-free flip groups merge exponentially many configurations into two states', () => {
  const groups = Array.from({ length: 20 }, (_, i) => ({
    id: String(i),
    outcomes: [
      { id: 'I', syndrome: '', sector: '0', probability: f(3, 4) },
      { id: 'X', syndrome: '', sector: '1', probability: f(1, 4) },
    ],
  }));
  const e = certifyExactCategoricalSectorMap({
    model: { ...r.model, syndromeBits: 0, logicalBits: 1, groups },
    predictions: [{ syndrome: '', sector: '0' }],
    maxStates: 2,
    maxTransitions: 100,
  });
  assert.equal(e.status, 'certified');
  assert.equal(e.certificate?.peakStates, 2);
  assert.equal(e.certificate?.transitions, 78);
  assert.deepEqual(e.certificate?.exactOptimalLogicalFailure, f(1048575, 2097152));
});
