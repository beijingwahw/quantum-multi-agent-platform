import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCzzdPositiveSignRemainder } from '../src/research/czzd-positive-sign-remainder.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('positive-scale primitive remainders preserve negative query signs and handle high-degree monomials', () => {
  const r = {
    balancedCubic: [f(0), f(-1), f(0), f(1)],
    queryPolynomial: [f(0), f(0), f(0), f(-1, 5)],
    maxSteps: 100,
    maxRationalBits: 1024,
  };
  const p = certifyCzzdPositiveSignRemainder(r);
  assert.deepEqual(p.certificate?.signRemainder, ['0', '-1']);
  assert.equal(p.certificate?.numericEqualityToOriginalQueryAsserted, false);
  const q = certifyCzzdPositiveSignRemainder({
    ...r,
    queryPolynomial: Array.from({ length: 73 }, (_, i) => f(i === 72 ? -1 : 0)),
  });
  assert.deepEqual(q.certificate?.signRemainder, ['0', '0', '-1']);
  assert.equal(
    certifyCzzdPositiveSignRemainder({
      ...r,
      queryPolynomial: Array.from({ length: 73 }, (_, i) => f(i === 72 ? -1 : 0)),
      maxSteps: 1,
    }).status,
    'positive-sign-reduction-step-budget-exhausted',
  );
});
