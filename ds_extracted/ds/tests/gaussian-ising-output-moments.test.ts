import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certifyGaussianIsingOutputMoments as cert } from '../src/research/gaussian-ising-output-moments.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
const r = (numerator: string, denominator = '1') => ({ numerator, denominator });
const q = (a: { numerator: string; denominator: string }) =>
  Number(a.numerator) / Number(a.denominator);
const o = { qubits: 2, edges: [{ u: 0, v: 1 }], event: { targetDown: [0, 1] }, time: f(3, 10) };
test('one-edge Gaussian characteristic polynomial reproduces the analytic mean and shared-draw fourth sine moment', () => {
  const x = cert({ ...o, thresholdProbability: f(1, 20) });
  assert.deepEqual(x.firstMomentPolynomial, { coefficients: ['2', '-2'], denominator: '4' });
  assert.deepEqual(x.crossMomentPolynomial, {
    coefficients: ['24', '-32', '0', '0', '8'],
    denominator: '64',
  });
  const q0 = Math.exp(-0.18),
    mean = (1 - q0) / 2,
    second = (3 - 4 * q0 + q0 ** 4) / 8;
  assert.ok(Math.abs(q(x.firstMoment.lower) - mean) < 1e-15);
  assert.ok(Math.abs(q(x.crossMoment.lower) - second) < 1e-15);
  assert.ok(q(x.covariance.lower) > 0);
  assert.ok(q(x.thresholdBound!.ensembleProbabilityAboveThresholdLower) > 0);
  assert.equal(x.sharedRandomRealizationInTwoCopies, true);
  assert.equal(x.perInstanceSamplerCertified, false);
});
test('complementary outputs can be negatively correlated even though their separate readout means are valid', () => {
  const x = cert({ ...o, comparisonEvent: { targetDown: [] } });
  const mean = (1 - Math.exp(-0.18)) / 2,
    second = (3 - 4 * Math.exp(-0.18) + Math.exp(-0.72)) / 8;
  assert.ok(Math.abs(q(x.crossMoment.lower) - (mean - second)) < 1e-15);
  assert.ok(q(x.covariance.upper) < 0);
  assert.equal(x.sameEvent, false);
  assert.throws(
    () => cert({ ...o, comparisonEvent: { targetDown: [] }, thresholdProbability: f(1, 2) }),
    /same event/,
  );
});
test('zero time and complete even-parity output window are exact; Gaussian characteristic saturates only by an interval', () => {
  const z = cert({ ...o, time: f(0) });
  assert.deepEqual(z.firstMoment.lower, r('0'));
  assert.deepEqual(z.crossMoment.upper, r('0'));
  const all = cert({
    qubits: 4,
    edges: [
      { u: 0, v: 1 },
      { u: 1, v: 2 },
      { u: 2, v: 3 },
    ],
    event: { minimumPairs: 0, maximumPairs: 2 },
    time: f(2),
  });
  assert.deepEqual(all.firstMoment.lower, r('1'));
  assert.deepEqual(all.crossMoment.lower, r('1'));
  const large = cert({ ...o, time: f(200) });
  assert.ok(q(large.firstMoment.lower) <= 0.5 && q(large.firstMoment.upper) >= 0.5);
  assert.equal(large.ensembleVerified, false);
});
test('balanced partition and work census reject unsupported contexts', () => {
  assert.throws(
    () =>
      cert({
        ...o,
        qubits: 3,
        edges: [
          { u: 0, v: 1 },
          { u: 1, v: 0 },
        ],
      }),
    /Duplicate/,
  );
  assert.throws(() => cert({ ...o, maxWork: 1 }), /work/);
  assert.throws(() => cert({ ...o, bipartiteLeft: [0, 1] }), /partition/);
});
