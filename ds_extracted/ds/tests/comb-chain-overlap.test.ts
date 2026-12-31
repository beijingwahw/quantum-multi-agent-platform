import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateCombChainOverlap as evaluate,
  type CombChainOverlapRequest,
} from '../src/research/comb-chain-overlap.js';
const p = (numerator: number, denominator = 1) => ({ numerator, denominator });
const base: CombChainOverlapRequest = {
  contextId: 'comb',
  grids: [
    { qubits: 1, offsetNumerator: 0, stepNumerator: 1, denominator: 1 },
    { qubits: 1, offsetNumerator: 0, stepNumerator: 1, denominator: 1 },
  ],
  leftCouplings: [p(1)],
  rightCouplings: [p(0)],
  maxInfidelity: p(1, 10),
  maxIntegerBits: 32768,
};
const s = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('two-site finite comb exact norm and overlap', () => {
  const r = evaluate(base);
  assert.deepEqual(r.leftNormSquared, s(7));
  assert.deepEqual(r.rightNormSquared, s(4));
  assert.deepEqual(r.unnormalizedOverlap, s(5));
  assert.deepEqual(r.normalizedFidelity, s(25, 28));
  assert.equal(r.meetsStepBudget, false);
});
test('exponent-pair contraction agrees with independent grid enumeration for 40 varied finite systems', () => {
  for (let k = 0; k < 40; k++) {
    const d = 2 + (k % 3),
      grids = Array.from({ length: d }, (_, i) => ({
        qubits: 1 + ((k + i) % 2),
        offsetNumerator: -1,
        stepNumerator: 1,
        denominator: 2,
      }));
    const left = Array.from({ length: d - 1 }, (_, i) => p(((k + i) % 5) - 2, 3)),
      right = Array.from({ length: d - 1 }, (_, i) => p(((k + 2 * i) % 5) - 2, 4));
    const r = evaluate({ ...base, grids, leftCouplings: left, rightCouplings: right }),
      value = (a: { numerator: string; denominator: string }) =>
        Number(a.numerator) / Number(a.denominator);
    let ll = 0,
      rr = 0,
      lr = 0;
    const xs = Array<number>(d).fill(0);
    const walk = (i: number) => {
      if (i === d) {
        const f = (cs: typeof left) =>
          cs.reduce((v, c, j) => v * (1 + (c.numerator / c.denominator) * xs[j]! * xs[j + 1]!), 1);
        const a = f(left),
          b = f(right);
        ll += a * a;
        rr += b * b;
        lr += a * b;
        return;
      }
      const g = grids[i]!;
      for (let j = 0; j < 2 ** g.qubits; j++) {
        xs[i] = (g.offsetNumerator + g.stepNumerator * j) / g.denominator;
        walk(i + 1);
      }
    };
    walk(0);
    for (const [a, b] of [
      [value(r.leftNormSquared), ll],
      [value(r.rightNormSquared), rr],
      [value(r.unnormalizedOverlap), lr],
    ])
      assert.ok(Math.abs(a! - b!) < 1e-9);
  }
});
test('large binary grid and chain need no amplitude enumeration', () => {
  const grids = Array.from({ length: 48 }, () => ({
    qubits: 32,
    offsetNumerator: 0,
    stepNumerator: 1,
    denominator: 2 ** 32,
  }));
  const c = Array.from({ length: 47 }, () => p(1));
  const r = evaluate({ ...base, grids, leftCouplings: c, rightCouplings: c });
  assert.equal(BigInt(r.gridAmplitudes), 1n << 1536n);
  assert.equal(BigInt(r.formalMonomialCountUpperBound), 1n << 47n);
  assert.deepEqual(r.normalizedFidelity, s(1));
  assert.equal(r.meetsStepBudget, true);
});
