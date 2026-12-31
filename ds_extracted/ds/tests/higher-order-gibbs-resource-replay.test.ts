import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planHigherOrderGibbsResource } from '../src/research/gibbs-chebyshev-certificate.js';
import { verifyHigherOrderGibbsResource } from '../src/research/higher-order-gibbs-resource-replay.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
test('independently replay Gibbs LCU normalization, state-preparation bounds and ideal width', () => {
  const r = {
      qubits: 2,
      terms: [
        { pauli: 'II', coefficient: f(7) },
        { pauli: 'ZY', coefficient: f(1) },
        { pauli: 'XI', coefficient: f(1) },
      ],
      inverseTemperature: f(1, 2),
      tolerance: f(1, 20),
      maxPoissonOrder: 20,
      maxPolynomialDegree: 20,
      maxIntegerBits: 1024,
    },
    p = planHigherOrderGibbsResource(r);
  assert.equal(verifyHigherOrderGibbsResource(r, p).certificate?.resources.idealWidth, 6);
  assert.equal(
    verifyHigherOrderGibbsResource(r, { ...p, resources: { ...p.resources, idealWidth: 5 } })
      .status,
    'proof-mismatch',
  );
});
