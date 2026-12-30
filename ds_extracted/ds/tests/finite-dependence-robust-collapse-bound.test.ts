import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteDependenceRobustCollapseBound } from '../src/research/finite-dependence-robust-collapse-bound.js';
const f = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
test('dependence-free trimmed Markov can be far tighter than ordinary Markov', () => {
  const p = certifyFiniteDependenceRobustCollapseBound({
    qubitFailureUpperBounds: [f(99, 100), f(1, 100), f(1, 100)],
    collapseThreshold: 2,
    maxIntegerBits: 128,
  });
  assert.equal(p.status, 'certified-finite-dependence-robust-collapse-bound');
  assert.deepEqual(p.certificate?.ordinaryMarkovBound, f(101, 200));
  assert.deepEqual(p.certificate?.robustBound, f(1, 50));
  assert.equal(p.certificate?.selectedRemovedCount, 1);
  assert.equal(p.certificate?.anyJointLawWithDeclaredMarginalUpperBounds, true);
});
test('single failure threshold recovers ordinary Markov union bound', () => {
  const p = certifyFiniteDependenceRobustCollapseBound({
    qubitFailureUpperBounds: [f(1, 8), f(1, 4)],
    collapseThreshold: 1,
    maxIntegerBits: 128,
  });
  assert.deepEqual(p.certificate?.robustBound, f(3, 8));
  assert.equal(p.certificate?.strictImprovement, false);
});
