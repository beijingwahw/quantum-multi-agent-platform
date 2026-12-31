import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  rewriteCommutingCliffordTCircuit,
  type CommutingCliffordTRewriteRequest,
} from '../src/research/commuting-clifford-t-rewrite.js';
const r: CommutingCliffordTRewriteRequest = {
  logicalQubits: 2,
  reference: [
    { id: 't0', gate: 't', qubits: [0] },
    { id: 'x1', gate: 'x', qubits: [1] },
    { id: 't1', gate: 't', qubits: [0] },
  ],
  maxRationalBits: 256,
  maxWorkPerCircuit: 10000,
  maxTotalWork: 100000,
  maxRewrites: 20,
  maxCommutations: 20,
  weights: { t: 10, ccz: 30, clifford: 1 },
};
test('verified disjoint commutation exposes nonadjacent T pair and preserves full algebraic circuit', () => {
  const e = rewriteCommutingCliffordTCircuit(r);
  assert.equal(e.status, 'verified-commutation-and-rewrite');
  assert.deepEqual(
    e.operations.map((o) => o.gate),
    ['s', 'x'],
  );
  assert.deepEqual(e.commutations, [{ leftOperationId: 'x1', rightOperationId: 't1' }]);
  assert.equal(e.verification?.selected?.improvement, 19);
  assert.equal(
    rewriteCommutingCliffordTCircuit({ ...r, maxCommutations: 0 }).status,
    'no-certified-cost-improvement',
  );
});
test('overlapping supports never commute and exhausted whole-proof budget preserves original program', () => {
  const overlapping = [
    { id: 'cx0', gate: 'cx' as const, qubits: [0, 1] },
    { id: 'x1', gate: 'x' as const, qubits: [1] },
    { id: 'cx1', gate: 'cx' as const, qubits: [0, 1] },
  ];
  const e = rewriteCommutingCliffordTCircuit({ ...r, reference: overlapping });
  assert.deepEqual(e.commutations, []);
  assert.equal(e.status, 'no-certified-cost-improvement');
  const capped = rewriteCommutingCliffordTCircuit({ ...r, maxTotalWork: 1 });
  assert.equal(capped.status, 'rewrite-work-budget-exhausted');
  assert.deepEqual(capped.operations, r.reference);
});
