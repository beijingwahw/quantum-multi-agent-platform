import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  synthesizeBoundedCliffordT,
  type BoundedCliffordTSynthesisRequest,
} from '../src/research/bounded-clifford-t-synthesis.js';
const r: BoundedCliffordTSynthesisRequest = {
  logicalQubits: 1,
  target: [
    { id: 't0', gate: 't', qubits: [0] },
    { id: 't1', gate: 't', qubits: [0] },
  ],
  alphabet: [
    { gate: 't', qubits: [0] },
    { gate: 's', qubits: [0] },
    { gate: 'x', qubits: [0] },
  ],
  weights: { t: 10, ccz: 30, clifford: 1 },
  maxWordLength: 3,
  maxVisitedWords: 100,
  maxQueueWords: 100,
  maxRationalBits: 256,
  maxWorkPerCircuit: 1000,
  maxTotalWork: 100000,
};
test('cost-ordered bounded exact synthesis discovers S as minimum-cost equivalent T-squared word', () => {
  const e = synthesizeBoundedCliffordT(r);
  assert.equal(e.status, 'minimum-cost-word-in-bounded-alphabet');
  assert.equal(e.selected?.cost, 1);
  assert.deepEqual(
    e.selected?.operations.map((op) => op.gate),
    ['s'],
  );
  const identity = synthesizeBoundedCliffordT({ ...r, target: [], maxWordLength: 0 });
  assert.equal(identity.status, 'minimum-cost-word-in-bounded-alphabet');
  assert.deepEqual(identity.selected?.operations, []);
});
test('word/queue/work bounds and finite alphabet nonexistence stay distinct', () => {
  assert.equal(
    synthesizeBoundedCliffordT({ ...r, maxVisitedWords: 1 }).status,
    'search-budget-exhausted',
  );
  assert.equal(
    synthesizeBoundedCliffordT({ ...r, maxQueueWords: 1 }).status,
    'search-budget-exhausted',
  );
  assert.equal(
    synthesizeBoundedCliffordT({ ...r, maxTotalWork: 1 }).status,
    'search-budget-exhausted',
  );
  assert.equal(
    synthesizeBoundedCliffordT({ ...r, alphabet: [{ gate: 'x', qubits: [0] }], maxWordLength: 2 })
      .status,
    'no-equivalent-word',
  );
});
