import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  rewriteVerifiedCliffordTCircuit,
  type VerifiedCliffordTRewriteRequest,
} from '../src/research/verified-clifford-t-rewrite.js';
const ops = (gates: Array<'t' | 'x' | 's' | 'h' | 'z'>) =>
  gates.map((gate, i) => ({ id: String(i), gate, qubits: [0] }));
const r: VerifiedCliffordTRewriteRequest = {
  logicalQubits: 1,
  reference: ops(['t', 'x', 't', 't', 't']),
  weights: { t: 10, ccz: 30, clifford: 1 },
  maxRationalBits: 256,
  maxWorkPerCircuit: 10000,
  maxTotalWork: 100000,
  maxRewrites: 20,
};
test('deterministic rewrite eliminates a T sandwich and groups T pairs with exact global algebraic proof', () => {
  const e = rewriteVerifiedCliffordTCircuit(r);
  assert.equal(e.status, 'verified-cost-reducing-rewrite');
  assert.deepEqual(
    e.operations.map((o) => o.gate),
    ['x', 's'],
  );
  assert.deepEqual(
    e.history.map((h) => h.rule),
    ['phase-sandwich-Pauli-projective', 'T-pair-to-S'],
  );
  assert.deepEqual(
    e.sourceMap.map((x) => x.sourceOperationIds),
    [
      ['0', '1', '2'],
      ['3', '4'],
    ],
  );
  assert.equal(e.verification.selected?.improvement, 39);
});
test('empty identity, bounded partial rewrite and unverified work preserve correct semantics', () => {
  const empty = rewriteVerifiedCliffordTCircuit({ ...r, reference: ops(['h', 'h']) });
  assert.equal(empty.status, 'verified-cost-reducing-rewrite');
  assert.equal(empty.operations.length, 0);
  const partial = rewriteVerifiedCliffordTCircuit({ ...r, maxRewrites: 1 });
  assert.equal(partial.status, 'verified-cost-reducing-rewrite');
  assert.equal(partial.rewriteBudgetReached, true);
  assert.deepEqual(
    partial.operations.map((o) => o.gate),
    ['x', 't', 't'],
  );
  const exhausted = rewriteVerifiedCliffordTCircuit({ ...r, maxTotalWork: 1 });
  assert.equal(exhausted.status, 'rewrite-not-certified');
  assert.deepEqual(exhausted.operations, r.reference);
});
