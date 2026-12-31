import assert from 'node:assert/strict';
import { test } from 'node:test';
import { produceCssLowerBoundProof } from '../src/research/css-proof-producer.js';
import { verifyCssLowerBoundProof } from '../src/research/css-proof-checker.js';

test('derived parity checks are reconstructed from original rows, not trusted declarations', () => {
  const m = {
    qubits: 5,
    checks: ['11110', '11101', '10111', '01111'],
    stabilizers: [],
    weightCutoff: 2,
  };
  const p = produceCssLowerBoundProof(m, 1000, { halfPacking: true, maximumDerivedCheckPairs: 8 });
  assert.equal(p.status, 'proved');
  if (p.status !== 'proved') return;
  assert.ok((p.proof.derivedCheckPairs?.length ?? 0) > 0);
  assert.equal(verifyCssLowerBoundProof(m, p.proof).lowerBound, 3);
  const first = p.proof.derivedCheckPairs![0]!;
  assert.throws(
    () => verifyCssLowerBoundProof(m, { ...p.proof, derivedCheckPairs: [[first[0], 99]] }),
    /Invalid derived/,
  );
  assert.throws(
    () => verifyCssLowerBoundProof(m, { ...p.proof, derivedCheckPairs: [first, first] }),
    /Duplicate/,
  );
  assert.throws(
    () => verifyCssLowerBoundProof(m, { ...p.proof, derivedCheckPairs: [[1, 0]] }),
    /Invalid derived/,
  );
  assert.throws(
    () => produceCssLowerBoundProof(m, 1000, { maximumDerivedCheckPairs: 129 }),
    /Invalid bounded/,
  );
});
