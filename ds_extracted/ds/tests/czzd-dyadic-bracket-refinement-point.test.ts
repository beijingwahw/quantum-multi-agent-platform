import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectCzzdDyadicBracketRefinementPoint } from '../src/research/czzd-dyadic-bracket-refinement-point.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('congruence-constrained midpoint planner either certifies a 3/4 contraction or withholds', () => {
  const r = {
      left: f(-1),
      right: f(1),
      minimumGridBits: 1,
      maximumGridBits: 20,
      maxRationalBits: 1024,
    },
    p = selectCzzdDyadicBracketRefinementPoint(r);
  assert.equal(p.status, 'selected-certified-middle-half-modular-test-point');
  assert.deepEqual(p.certificate?.maximumRetainedWidth, f(3, 2));
  assert.equal(p.certificate?.signEvaluationEstablished, false);
  assert.equal(
    selectCzzdDyadicBracketRefinementPoint({
      left: f(1, 100),
      right: f(2, 100),
      minimumGridBits: 1,
      maximumGridBits: 2,
      maxRationalBits: 1024,
    }).status,
    'modular-grid-refinement-budget-exhausted',
  );
});
