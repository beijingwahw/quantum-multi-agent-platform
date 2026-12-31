import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyCssCleaningSequence,
  type CssCleaningSequenceRequest,
} from '../src/research/css-cleaning-sequence.js';
import { verifyCssCleaningSequence } from '../src/research/css-cleaning-sequence-replay.js';
const checks = ['1111000', '1100110', '1010101'],
  edges = Array.from({ length: 6 }, (_, i) => [i, i + 1] as const);
test('independent enumerated CSS normalizer and shortest-path replay verifies cleaning sequence and bounded negative search', () => {
  const model: CssCleaningSequenceRequest = {
    qubits: 7,
    xChecks: checks,
    zChecks: checks,
    edges,
    cleanableRegions: [
      { id: 'A', qubits: [0, 1, 2] },
      { id: 'B', qubits: [3, 4, 5] },
    ],
    spread: 0,
    maxLevel: 3,
    maxTransitions: 100,
  };
  const r = { model, maximumExhaustiveOperations: 100000 },
    p = certifyCssCleaningSequence(model);
  assert.equal(verifyCssCleaningSequence(r, p).certificate?.level, 2);
  if (p.status !== 'certified') throw new Error('Expected certified cleaning sequence');
  assert.equal(verifyCssCleaningSequence(r, { ...p, level: 1 }).status, 'proof-mismatch');
  const changed = { ...model, spread: 1 };
  assert.equal(
    verifyCssCleaningSequence({ ...r, model: changed }, certifyCssCleaningSequence(changed))
      .certificate?.declaredSearchStatus,
    'no-sequence-in-candidates',
  );
});
