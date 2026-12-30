import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteCommonModeCollapseTail } from '../src/research/finite-common-mode-collapse-tail.js';
const f = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
test('heterogeneous shared-U finite collapse tail strictly improves the paper union bound', () => {
  const r = {
      qubitFailureUpperBounds: [f(1, 5), f(1, 10)],
      beta: f(1, 2),
      collapseThreshold: 2,
      maxIntegerBits: 128,
      maxProbabilityCellUpdates: 1000,
    },
    p = certifyFiniteCommonModeCollapseTail(r);
  assert.equal(p.status, 'certified-exact-finite-common-mode-collapse-tail');
  // U<=1/20 forces both; 1/20<U<=1/10 forces only first (second residual 1/20); otherwise both residual.
  assert.deepEqual(p.certificate?.exactCollapseRisk, f(57, 1000));
  assert.deepEqual(p.certificate?.paperUnionBound, f(11, 100));
  assert.equal(p.certificate?.strictImprovement, true);
  assert.equal(
    certifyFiniteCommonModeCollapseTail({ ...r, maxProbabilityCellUpdates: 1 }).status,
    'common-mode-tail-work-budget-exhausted',
  );
});
test('independent beta=0 and completely shared beta=1 give exact endpoint tails', () => {
  const r = {
    qubitFailureUpperBounds: [f(1, 5), f(1, 10)],
    collapseThreshold: 2,
    maxIntegerBits: 128,
    maxProbabilityCellUpdates: 1000,
  };
  assert.deepEqual(
    certifyFiniteCommonModeCollapseTail({ ...r, beta: f(0, 1) }).certificate?.exactCollapseRisk,
    f(1, 50),
  );
  assert.deepEqual(
    certifyFiniteCommonModeCollapseTail({ ...r, beta: f(1, 1) }).certificate?.exactCollapseRisk,
    f(1, 10),
  );
});
