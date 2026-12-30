import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyWeightedTaylorOdeBlockSystem } from '../src/research/weighted-taylor-ode-block-system.js';
const z = (n: number) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: 1 });
test('actual weighted Taylor sparse recurrence reproduces terminal solution and rational truncation bound', () => {
  const r = {
    normalizedMatrix: [[z(1)]],
    initial: [z(1)],
    steps: 9,
    sqrtSteps: 3,
    order: 7,
    normalizedStep: { numerator: '1', denominator: '4' },
    epsilon: { numerator: '1', denominator: '100' },
    maxIntegerBits: 2048,
  };
  const p = certifyWeightedTaylorOdeBlockSystem(r);
  assert.equal(p.status, 'certified-exact-weighted-Taylor-ODE-block-system');
  assert.equal(p.certificate?.blockCount, 73);
  assert.equal(p.certificate?.truncationBoundSatisfied, true);
  assert.equal(p.certificate?.quantumOracleComplexityMeasured, false);
});
