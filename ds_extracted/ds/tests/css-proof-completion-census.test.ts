import assert from 'node:assert/strict';
import { test } from 'node:test';
import { produceCssLowerBoundProof } from '../src/research/css-proof-producer.js';
import { verifyCssLowerBoundProof } from '../src/research/css-proof-checker.js';
const h = ['1111000', '1100110', '1010101'];
test('explicit complete terminal census compresses Steane lower proof with a strict shared completion budget', () => {
  const m = { qubits: 7, checks: h, stabilizers: h, weightCutoff: 2 };
  const p = produceCssLowerBoundProof(m, 1, {
    maximumCompletionBits: 7,
    maximumCompletionStates: 128,
  });
  assert.equal(p.status, 'proved');
  if (p.status !== 'proved') return;
  assert.equal(p.proof.records.length, 1);
  assert.equal(p.proof.records[0]?.kind, 'enumerated-completions');
  assert.equal(verifyCssLowerBoundProof(m, p.proof).lowerBound, 3);
  assert.throws(
    () => verifyCssLowerBoundProof(m, { ...p.proof, completionStateCap: 127 }),
    /budget/,
  );
  assert.throws(
    () =>
      verifyCssLowerBoundProof(m, {
        ...p.proof,
        records: [{ kind: 'enumerated-completions', freeCount: 7, statesVisited: 127 }],
      }),
    /population/,
  );
  assert.equal(
    produceCssLowerBoundProof({ ...m, weightCutoff: 3 }, 1, {
      maximumCompletionBits: 7,
      maximumCompletionStates: 128,
    }).status,
    'witness',
  );
  assert.equal(
    produceCssLowerBoundProof(m, 1, { maximumCompletionBits: 7, maximumCompletionStates: 127 })
      .status,
    'budget-exhausted',
  );
});
