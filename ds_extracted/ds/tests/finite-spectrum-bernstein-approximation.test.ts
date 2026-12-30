import test from 'node:test';
import assert from 'node:assert/strict';
import { constructFiniteSpectrumBernstein as construct } from '../src/research/finite-spectrum-bernstein-approximation.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
const base = {
  nodes: [
    { x: f(-1, 2), target: f(-1) },
    { x: f(1, 2), target: f(1) },
  ],
  parity: 'odd' as const,
  tolerance: f(1, 4),
  maxDegree: 31,
  maxWork: 100000,
  maxIntegerBits: 2048,
};
const value = (v: { numerator: string; denominator: string }) =>
  Number(v.numerator) / Number(v.denominator);
test('positive Bernstein construction approximates separated opposite targets without Lagrange overshoot', () => {
  const r = construct(base);
  assert.equal(r.status, 'bounded-approximation-certified');
  const best = r.best!;
  assert.ok(value(best.normUpper) <= 1 && value(best.maxNodeError) <= 0.25);
  for (const [i, c] of best.coefficients.entries())
    assert.equal(value(c), -value(best.coefficients[best.degree - i]!));
  assert.equal(best.degree % 2, 1);
});
test('nearby opposite nodes cannot be claimed under a low family degree or work cap', () => {
  assert.equal(
    construct({
      ...base,
      nodes: [
        { x: f(-1, 100), target: f(-1) },
        { x: f(1, 100), target: f(1) },
      ],
      maxDegree: 3,
      tolerance: f(1, 10),
    }).status,
    'degree-cap-no-target',
  );
  assert.equal(construct({ ...base, maxWork: 1 }).status, 'work-budget-exhausted');
});
test('independent numerical Bernstein convex sums remain bounded across a dense grid', () => {
  const r = construct({
    ...base,
    parity: 'unrestricted',
    nodes: [
      { x: f(-1), target: f(0) },
      { x: f(0), target: f(1) },
      { x: f(1), target: f(0) },
    ],
    tolerance: f(1, 4),
  });
  assert.equal(r.status, 'bounded-approximation-certified');
  const best = r.best!,
    d = best.degree;
  for (let i = 0; i <= 100; i++) {
    const t = i / 100;
    let bin = 1,
      total = 0;
    for (let k = 0; k <= d; k++) {
      total += value(best.coefficients[k]!) * bin * t ** k * (1 - t) ** (d - k);
      bin = (bin * (d - k)) / (k + 1);
    }
    assert.ok(Math.abs(total) <= 1 + 1e-12);
  }
});
