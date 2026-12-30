import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectEquivalentCliffordTCircuit,
  type CliffordTEquivalentSelectionRequest,
} from '../src/research/clifford-t-equivalent-selection.js';
const ops = (gates: Array<'t' | 'x' | 's' | 'h'>) =>
  gates.map((gate, i) => ({ id: String(i), gate, qubits: [0] }));
const r: CliffordTEquivalentSelectionRequest = {
  logicalQubits: 1,
  reference: ops(['t', 'x', 't']),
  candidates: [
    { id: 'X', operations: ops(['x']) },
    { id: 'wrong', operations: ops(['s']) },
    { id: 'long', operations: ops(['h', 'h', 'x']) },
  ],
  weights: { t: 10, ccz: 30, clifford: 1 },
  maxRationalBits: 256,
  maxWorkPerCircuit: 10000,
  maxTotalWork: 100000,
};
test('algebraic projective equivalence removes two T operations without rounding global phase', () => {
  const e = selectEquivalentCliffordTCircuit(r);
  assert.equal(e.status, 'minimum-symbolic-cost-in-declared-equivalent-family');
  assert.deepEqual(e.selected, { id: 'X', symbolicCost: 1, improvement: 20 });
  assert.equal(e.candidates[1]?.equivalent, false);
  assert.equal(e.candidates[2]?.equivalent, true);
  const s = selectEquivalentCliffordTCircuit({
    ...r,
    reference: ops(['t', 't']),
    candidates: [{ id: 'S', operations: ops(['s']) }],
  });
  assert.deepEqual(s.selected, { id: 'S', symbolicCost: 1, improvement: 19 });
});
test('reference fallback and incomplete candidate family never claim an unproven lower cost optimum', () => {
  assert.equal(
    selectEquivalentCliffordTCircuit({ ...r, candidates: [{ id: 'bad', operations: ops(['s']) }] })
      .selected?.id,
    null,
  );
  assert.equal(
    selectEquivalentCliffordTCircuit({ ...r, maxTotalWork: 1 }).status,
    'total-work-budget-exhausted',
  );
  assert.equal(
    selectEquivalentCliffordTCircuit({
      ...r,
      reference: ops(['x']),
      candidates: [{ id: 'Xlong', operations: ops(['h', 'h', 'x', 'h', 'h']) }],
      maxWorkPerCircuit: 60,
    }).status,
    'incomplete-candidate-census',
  );
});
