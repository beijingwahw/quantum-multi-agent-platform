import test from 'node:test';
import assert from 'node:assert/strict';
import { certifyFiniteSpectrumPolynomial as certify } from '../src/research/finite-spectrum-polynomial-certificate.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
const base = {
  nodes: [
    { x: f(-1), target: f(-1) },
    { x: f(1), target: f(1) },
  ],
  parity: 'odd' as const,
  tolerance: f(0),
  normBudget: f(1),
  maxCells: 32,
  maxIntegerBits: 1024,
};
test('exact interpolation on separated encoded nodes may be bounded while nearby opposite values overshoot', () => {
  const good = certify(base);
  assert.equal(good.status, 'certified');
  assert.equal(good.degree, 1);
  assert.deepEqual(good.uniformNormUpper, { numerator: '1', denominator: '1' });
  const bad = certify({
    ...base,
    nodes: [
      { x: f(-1, 2), target: f(-1) },
      { x: f(1, 2), target: f(1) },
    ],
  });
  assert.equal(bad.status, 'norm-counterexample');
  assert.deepEqual(bad.counterexample, {
    x: { numerator: '-1', denominator: '1' },
    value: { numerator: '-2', denominator: '1' },
  });
});
test('Bernstein subdivision certifies the norm without a coarse sufficient coefficient test claiming rejection', () => {
  const request = {
    ...base,
    nodes: [
      { x: f(-1), target: f(0) },
      { x: f(0), target: f(1) },
      { x: f(1), target: f(0) },
    ],
    parity: 'even' as const,
    powerCoefficients: [f(1), f(0), f(-1)],
  };
  assert.equal(certify({ ...request, maxCells: 1 }).status, 'norm-cell-budget-exhausted');
  const r = certify(request);
  assert.equal(r.status, 'certified');
  assert.equal(r.cellProof.length, 2);
  assert.deepEqual(r.uniformNormUpper, { numerator: '1', denominator: '1' });
  assert.equal(certify({ ...request, parity: 'odd' }).status, 'parity-mismatch');
  assert.equal(certify({ ...request, powerCoefficients: [f(0)] }).status, 'node-mismatch');
});
test('32 rational three-node polynomials replay exact interpolation and bounded-grid sanity checks', () => {
  for (let i = 0; i < 32; i++) {
    const a = (i % 5) - 2,
      b = (i % 7) - 3,
      c = (i % 3) - 1;
    const nodes = [-1, 0, 1].map((x) => ({ x: f(x), target: f(a + b * x + c * x * x, 8) }));
    const r = certify({ ...base, nodes, parity: 'unrestricted' });
    assert.equal(r.status, 'certified');
    assert.deepEqual(r.maxNodeError, { numerator: '0', denominator: '1' });
    const bound = Number(r.uniformNormUpper!.numerator) / Number(r.uniformNormUpper!.denominator);
    for (let j = 0; j <= 100; j++) {
      const x = -1 + j / 50;
      assert.ok(Math.abs((a + b * x + c * x * x) / 8) <= bound + 1e-12);
    }
  }
});
