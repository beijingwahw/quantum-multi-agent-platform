import test from 'node:test';
import assert from 'node:assert/strict';
import { compareSchedulingResults } from '../src/research/scheduling-baseline-report.js';

const q = {
  objective: 10,
  feasible: true,
  wallClockMs: 2,
  resourceCost: { logicalQubits: 4 },
} as const;

test('requires proven classical optimum before allowing an advantage claim', () => {
  const result = compareSchedulingResults(
    { backend: 'cp-sat', objective: 10, provenOptimal: false, wallClockMs: 10, feasible: true },
    q,
  );
  assert.equal(result.conclusion, 'inconclusive');
  assert.equal(result.advantageClaimAllowed, false);
});

test('records a classical win against a proven optimum', () => {
  const result = compareSchedulingResults(
    { backend: 'milp', objective: 12, provenOptimal: true, wallClockMs: 10, feasible: true },
    q,
  );
  assert.equal(result.conclusion, 'classical-baseline-wins');
  assert.equal(result.objectiveGap, 1 / 6);
});

test('does not infer a conclusion from infeasible samples', () => {
  const result = compareSchedulingResults(
    { backend: 'cp-sat', objective: 12, provenOptimal: true, wallClockMs: 10, feasible: true },
    { ...q, feasible: false },
  );
  assert.equal(result.objectiveGap, null);
  assert.equal(result.conclusion, 'inconclusive');
});
