import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteBlockCollapseUnionBudget } from '../src/research/finite-block-collapse-union-budget.js';
import { verifyFiniteBlockCollapseUnionBudget } from '../src/research/finite-block-collapse-union-budget-replay.js';
const f = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
test('independent local subset and global containment replay rejects fabricated circuit risk', () => {
  const r = {
      qubitFailureUpperBounds: [f(99, 100), f(1, 100), f(1, 100), f(1, 100)],
      blocks: [
        { id: 'shared', qubits: [0, 1, 2], collapseThreshold: 2 },
        { id: 'single', qubits: [3], collapseThreshold: 1 },
      ],
      circuitCollapseThreshold: 2,
      circuitRiskBudget: f(3, 100),
      maxIntegerBits: 128,
    },
    p = certifyFiniteBlockCollapseUnionBudget(r);
  assert.equal(verifyFiniteBlockCollapseUnionBudget(r, p, 8).certificate?.admitted, true);
  assert.equal(
    verifyFiniteBlockCollapseUnionBudget(r, p, 7).status,
    'local-collapse-replay-withheld',
  );
  const bad = structuredClone(p);
  if (!bad.certificate) throw new Error('missing risk');
  bad.certificate.circuitCollapseUpperBound = f(0, 1);
  assert.equal(verifyFiniteBlockCollapseUnionBudget(r, bad, 8).status, 'proof-mismatch');
});
