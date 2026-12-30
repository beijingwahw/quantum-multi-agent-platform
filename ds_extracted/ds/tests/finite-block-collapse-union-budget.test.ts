import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteBlockCollapseUnionBudget } from '../src/research/finite-block-collapse-union-budget.js';
const f = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
test('block event containment plus exact robust union can admit without conservative proportional shares', () => {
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
  assert.equal(p.status, 'certified-block-collapse-budget-feasible');
  assert.equal(p.certificate?.eventContainment, true);
  assert.deepEqual(p.certificate?.circuitCollapseUpperBound, f(3, 100));
  assert.equal(p.certificate?.allProportionalSharesSatisfied, false);
  const bad = certifyFiniteBlockCollapseUnionBudget({ ...r, circuitCollapseThreshold: 1 });
  assert.equal(bad.status, 'certified-block-collapse-budget-not-admitted');
  assert.equal(bad.certificate?.eventContainment, false);
  assert.deepEqual(bad.certificate?.circuitCollapseUpperBound, f(1, 1));
});
