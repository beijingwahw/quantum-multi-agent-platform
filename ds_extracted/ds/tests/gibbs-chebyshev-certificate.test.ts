import assert from 'node:assert/strict';
import test from 'node:test';
import {
  certifyGibbsChebyshevPolynomial as certify,
  planHigherOrderGibbsResource as plan,
} from '../src/research/gibbs-chebyshev-certificate.js';
const r = (numerator: number, denominator = 1) => ({ numerator, denominator });
const num = (x: { numerator: string; denominator: string }) =>
  Number(x.numerator) / Number(x.denominator);
function evaluate(
  coefficients: ReadonlyArray<{ numerator: string; denominator: string }>,
  x: number,
) {
  let a = 1,
    b = x,
    sum = 0;
  for (let i = 0; i < coefficients.length; i++) {
    const value = i === 0 ? a : i === 1 ? b : 2 * x * b - a;
    sum += num(coefficients[i]!) * value;
    if (i >= 2) {
      a = b;
      b = value;
    }
  }
  return sum;
}
const base = {
  tau: r(1),
  tolerance: r(1, 1_000_000),
  maxPoissonOrder: 36,
  maxPolynomialDegree: 36,
  maxIntegerBits: 4096,
};

test('Chebyshev coefficient mass proves unit-circle admissibility and exact uniform error at the left endpoint', () => {
  const result = certify(base);
  assert.equal(result.status, 'certified');
  assert.ok(result.uniformError && result.coefficientL1 && result.degree !== null);
  const error = num(result.uniformError),
    mass = num(result.coefficientL1);
  assert.ok(error <= 1e-6);
  assert.ok(Math.abs(mass + error - 1) < 1e-12);
  assert.ok(
    Math.abs(result.coefficients.reduce((sum, v) => sum + Math.abs(num(v)), 0) - mass) < 1e-12,
  );
  assert.ok(Math.abs(1 - evaluate(result.coefficients, -1) - error) < 1e-12);
  for (let i = 0; i <= 500; i++) {
    const x = -1 + (2 * i) / 500;
    assert.ok(Math.abs(evaluate(result.coefficients, x) - Math.exp(-(1 + x))) <= error + 1e-13);
  }
  const previous = certify({ ...base, maxPolynomialDegree: result.degree - 1 });
  assert.equal(previous.status, 'degree-budget-exhausted');
  assert.ok(num(previous.uniformError) > 1e-6);
});

test('zero temperature parameter, insufficient normalization and truncated degree are distinguished', () => {
  const zero = certify({ ...base, tau: r(0), maxPoissonOrder: 0, maxPolynomialDegree: 0 });
  assert.equal(zero.degree, 0);
  assert.deepEqual(zero.coefficients, [{ numerator: '1', denominator: '1' }]);
  assert.deepEqual(zero.uniformError, { numerator: '0', denominator: '1' });
  assert.equal(
    certify({ ...base, tau: r(32), maxPoissonOrder: 1, maxPolynomialDegree: 1 }).status,
    'normalization-order-insufficient',
  );
  assert.equal(certify({ ...base, maxPolynomialDegree: 0 }).status, 'degree-budget-exhausted');
  assert.throws(() => certify({ ...base, tau: r(-1) }), /bounded/);
});

test('64 independent dense scalar evaluations obey polynomial uniform mass bound across rational beta scales', () => {
  let seed = 7291;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let trial = 0; trial < 64; trial++) {
    const tau = r(draw(25), 4),
      cap = 2 + draw(22);
    const result = certify({ ...base, tau, maxPolynomialDegree: cap });
    assert.ok(result.uniformError);
    const error = num(result.uniformError);
    for (let i = 0; i <= 64; i++) {
      const x = -1 + (2 * i) / 64;
      assert.ok(
        Math.abs(
          evaluate(result.coefficients, x) - Math.exp((-tau.numerator / tau.denominator) * (1 + x)),
        ) <=
          error + 2e-12,
      );
    }
  }
});

test('higher-order noncommuting Pauli LCU combines duplicates and discards identity shift; Gibbs success and normalized distance agree with exact spectrum', () => {
  const request = {
    qubits: 3,
    terms: [
      { pauli: 'XXX', coefficient: r(2) },
      { pauli: 'XXX', coefficient: r(-1) },
      { pauli: 'ZII', coefficient: r(1) },
      { pauli: 'YII', coefficient: r(1) },
      { pauli: 'YII', coefficient: r(-1) },
      { pauli: 'III', coefficient: r(500) },
    ],
    inverseTemperature: r(1),
    tolerance: r(1, 1_000_000),
    maxPoissonOrder: 36,
    maxPolynomialDegree: 36,
    maxIntegerBits: 4096,
  };
  const result = plan(request);
  assert.equal(result.polynomial.status, 'certified');
  assert.equal(result.resources.lcuTerms, 2);
  assert.equal(result.resources.maxInteractionOrder, 3);
  assert.equal(result.resources.idealWidth, 8);
  assert.deepEqual(result.alpha, { numerator: '2', denominator: '1' });
  assert.deepEqual(result.identityShift, { numerator: '500', denominator: '1' });
  const x = [-Math.SQRT1_2, Math.SQRT1_2],
    approx = x.map((v) => evaluate(result.polynomial.coefficients, v) ** 2),
    ideal = x.map((v) => Math.exp(-2 * (1 + v)));
  const success = (approx[0]! + approx[1]!) / 2,
    idealSum = ideal[0]! + ideal[1]!;
  const trace = Math.abs(approx[0]! / (2 * success) - ideal[0]! / idealSum);
  assert.ok(success + 1e-12 >= num(result.successProbabilityLower!));
  assert.ok(trace <= num(result.normalizedTraceDistanceUpper!) + 1e-12);
  assert.deepEqual(
    plan({ ...request, terms: request.terms.filter((t) => t.pauli !== 'III') }).polynomial,
    result.polynomial,
  );
  const trivial = plan({ ...request, inverseTemperature: r(0) });
  assert.equal(trivial.resources.idealWidth, 6);
  assert.deepEqual(trivial.successProbabilityLower, { numerator: '1', denominator: '1' });
});

test('zero/cancelled Hamiltonian is exact maximally mixed, and malformed Pauli data are rejected', () => {
  const request = {
    qubits: 2,
    terms: [
      { pauli: 'XX', coefficient: r(1) },
      { pauli: 'XX', coefficient: r(-1) },
    ],
    inverseTemperature: r(2),
    tolerance: r(1, 1000),
    maxPoissonOrder: 0,
    maxPolynomialDegree: 0,
    maxIntegerBits: 512,
  };
  const result = plan(request);
  assert.equal(result.resources.lcuTerms, 0);
  assert.equal(result.resources.idealWidth, 4);
  assert.deepEqual(result.normalizedTraceDistanceUpper, { numerator: '0', denominator: '1' });
  assert.throws(() => plan({ ...request, terms: [{ pauli: 'XQ', coefficient: r(1) }] }), /Pauli/);
});
