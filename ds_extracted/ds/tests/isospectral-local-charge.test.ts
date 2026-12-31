import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateIsospectralLocalCharge as evaluate,
  type IsospectralLocalChargeRequest,
} from '../src/research/isospectral-local-charge.js';
const base: IsospectralLocalChargeRequest = {
  contextId: 'clifford',
  qubits: 3,
  gates: [{ control: 0, target: 1 }],
  terms: [{ pauli: 'IZI', numerator: 1 }],
  coefficientDenominator: 1,
  initialZ: [
    { numerator: 1, denominator: 2 },
    { numerator: 1, denominator: 2 },
    { numerator: 0, denominator: 1 },
  ],
  maximumVisibleWeight: 1,
  maxExactNormRank: 10,
  maxWork: 100000,
  maxIntegerBits: 4096,
};
const p = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('same spectrum can remove a strictly local conserved equality without claiming thermalization', () => {
  const r = evaluate(base);
  assert.equal(r.before.localEquality, true);
  assert.deepEqual(r.before.conservedInitialValue, p(1, 2));
  assert.equal(r.after.localEquality, false);
  assert.deepEqual(r.after.conservedInitialValue, p(1, 4));
  assert.deepEqual(r.after.wideNormUpper, p(1));
  assert.deepEqual(r.after.localConstraint, { lower: p(-3, 4), upper: p(5, 4) });
  assert.equal(r.thermalizationProved, false);
});
test('rank-restricted exact wide norm keeps coefficient cancellations instead of adding all magnitudes', () => {
  const terms = ['ZII', 'IZI', 'IIZ', 'ZZI', 'IZZ'].map((pauli, i) => ({
    pauli,
    numerator: i === 4 ? -1 : 1,
  }));
  const r = evaluate({ ...base, gates: [], terms, maximumVisibleWeight: 0 });
  assert.deepEqual(r.after.wideNormUpper, p(3));
  assert.deepEqual(r.after.triangleUpper, p(5));
  assert.equal(r.after.wideNormExact, true);
  const a = evaluate({ ...base, gates: [], terms, maximumVisibleWeight: 0, maxExactNormRank: 1 });
  assert.equal(a.after.wideNormExact, false);
  assert.deepEqual(a.after.wideNormUpper, p(5));
});
test('exact conjugation and wide norm agree with complete direct basis census', () => {
  for (let k = 0; k < 40; k++) {
    const n = 5,
      terms = Array.from({ length: 8 }, (_, i) => ({
        pauli: Array.from({ length: n }, (_, j) =>
          ((i * 7 + k * 3 + 1) >> j) & 1 ? 'Z' : 'I',
        ).join(''),
        numerator: ((i + k) % 7) - 3,
      }));
    const gates = Array.from({ length: 4 }, (_, i) => ({
      control: (i + k) % n,
      target: (i + k + 1) % n,
    }));
    const r = evaluate({
      ...base,
      qubits: n,
      gates,
      terms,
      initialZ: Array.from({ length: n }, () => ({ numerator: 1, denominator: 3 })),
      maximumVisibleWeight: 0,
    });
    const decode = (s: number) => {
      for (const g of gates) if (((s >> g.control) & 1) !== 0) s ^= 1 << g.target;
      return s;
    };
    let norm = 0;
    for (let x = 0; x < 2 ** n; x++) {
      const state = decode(x);
      let sum = 0;
      for (const t of terms)
        if (t.pauli.includes('Z')) {
          let parity = 0;
          for (let j = 0; j < n; j++) if (t.pauli[j] === 'Z') parity ^= (state >> j) & 1;
          sum += (parity === 0 ? 1 : -1) * t.numerator;
        }
      norm = Math.max(norm, Math.abs(sum));
    }
    assert.deepEqual(r.after.wideNormUpper, p(norm));
  }
});
