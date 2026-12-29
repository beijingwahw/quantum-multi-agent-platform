import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  planChebyshevFourierFold as fold,
  type ChebyshevFoldRequest,
} from '../src/research/chebyshev-fourier-fold.js';
const base: ChebyshevFoldRequest = {
  contextId: 'cheb',
  gridQubits: [3],
  degreeCap: [3],
  coefficients: [
    { degrees: [0], realNumerator: 2, imagNumerator: 0 },
    { degrees: [2], realNumerator: 3, imagNumerator: 1 },
  ],
  coefficientDenominator: 1,
  maximumPhaseExponent: [4],
  maximumStateNormError: { numerator: 0, denominator: 1 },
  maximumExpandedTerms: 100,
  maxIntegerBits: 4096,
};
test('sparse coefficients split into exact paired modes and mirror-fold redundant qubit', () => {
  const r = fold(base);
  assert.equal(r.expandedCoefficientCount, 3);
  assert.equal(r.foldControlledNots, 3);
  assert.deepEqual(r.coefficientNormSquared, { numerator: '9', denominator: '1' });
  assert.deepEqual(r.unnormalizedTargetGridNormSquared, { numerator: '72', denominator: '1' });
  assert.deepEqual(r.ancillaZeroFailureUpperBound, { numerator: '0', denominator: '1' });
  assert.equal(r.coefficientLoadingRequired, true);
});
test('direct multidimensional complex polynomial matches sparse Fourier expansion and grid norm', () => {
  const req = {
    ...base,
    gridQubits: [2, 3],
    degreeCap: [2, 3],
    maximumPhaseExponent: [3, 4],
    coefficients: [
      { degrees: [0, 0], realNumerator: 1, imagNumerator: 1 },
      { degrees: [2, 1], realNumerator: 3, imagNumerator: -2 },
      { degrees: [0, 3], realNumerator: 2, imagNumerator: 0 },
    ],
  };
  const r = fold(req),
    den = Number(r.coefficientNumeratorDenominator);
  assert.equal(r.expandedCoefficientCount, 7);
  let norm = 0;
  for (let x = 0; x < 4; x++)
    for (let y = 0; y < 8; y++) {
      const points = [(Math.PI * (x + 0.5)) / 4, (Math.PI * (y + 0.5)) / 8];
      const target = req.coefficients.reduce(
        (s, c) => {
          const v = c.degrees.reduce((m, k, i) => m * Math.cos(k * points[i]!), 1);
          return [s[0]! + v * c.realNumerator, s[1]! + v * c.imagNumerator];
        },
        [0, 0],
      );
      const actual = r.expandedCoefficients.reduce(
        (s, c) => {
          const phase = c.modes.reduce(
            (a, k, i) =>
              a +
              (k +
                Number(r.fourierPlan.axes[i]!.waveNumberShift.numerator) /
                  Number(r.fourierPlan.axes[i]!.waveNumberShift.denominator)) *
                points[i]!,
            0,
          );
          const re = Number(c.realNumerator) / den,
            im = Number(c.imagNumerator) / den;
          return [
            s[0]! + re * Math.cos(phase) - im * Math.sin(phase),
            s[1]! + re * Math.sin(phase) + im * Math.cos(phase),
          ];
        },
        [0, 0],
      );
      assert.ok(Math.hypot(actual[0]! - target[0]!, actual[1]! - target[1]!) < 1e-12);
      norm += target[0]! ** 2 + target[1]! ** 2;
    }
  const n = r.unnormalizedTargetGridNormSquared;
  assert.ok(Math.abs(norm - Number(n.numerator) / Number(n.denominator)) < 1e-10);
});
test('unaliased degree and expansion work are hard gates', () => {
  assert.throws(() => fold({ ...base, maximumExpandedTerms: 2 }), /expansion work/);
  assert.throws(() => fold({ ...base, degreeCap: [8] }), /unaliased/);
  assert.throws(
    () => fold({ ...base, coefficients: [base.coefficients[0]!, base.coefficients[0]!] }),
    /Duplicate/,
  );
});
test('actual mirror CNOTs and final Hadamard isolate the redundant bit; truncation leakage respects bound', () => {
  type C = [number, number];
  function replay(cut: number) {
    const r = fold({ ...base, maximumPhaseExponent: [cut] }),
      a = r.fourierPlan.axes[0]!,
      n = a.gridQubits,
      N = 1 << n;
    const v = (q: { numerator: string; denominator: string }) =>
      Number(q.numerator) / Number(q.denominator);
    const norm = Math.sqrt(v(r.coefficientNormSquared)),
      den = Number(r.coefficientNumeratorDenominator);
    const state: C[] = Array.from({ length: N }, () => [0, 0]);
    for (const c of r.expandedCoefficients)
      state[c.modes[0]!] = [
        Number(c.realNumerator) / (den * norm),
        Number(c.imagNumerator) / (den * norm),
      ];
    const phase = (i: number, t: number) => {
      const [re, im] = state[i]!,
        x = Math.cos(2 * Math.PI * t),
        y = Math.sin(2 * Math.PI * t);
      state[i] = [re * x - im * y, re * y + im * x];
    };
    const H = (q: number) => {
      const mask = 1 << q;
      for (let i = 0; i < N; i++)
        if ((i & mask) === 0) {
          const x = state[i]!,
            y = state[i | mask]!;
          state[i] = [(x[0] + y[0]) / Math.sqrt(2), (x[1] + y[1]) / Math.sqrt(2)];
          state[i | mask] = [(x[0] - y[0]) / Math.sqrt(2), (x[1] - y[1]) / Math.sqrt(2)];
        }
    };
    for (const gate of a.gates) {
      if (gate.kind === 'h') H(gate.qubit);
      else {
        const mask = gate.kind === 'p' ? 1 << gate.qubit : (1 << gate.control) | (1 << gate.target);
        for (let i = 0; i < N; i++) if ((i & mask) === mask) phase(i, v(gate.turns));
      }
    }
    for (let i = 0; i < N; i++) phase(i, v(r.fourierPlan.globalPhaseTurns));
    for (const c of r.folds[0]!.controlledNots)
      for (let i = 0; i < N; i++)
        if ((i & (1 << c.control)) !== 0 && (i & (1 << c.target)) === 0) {
          const j = i | (1 << c.target);
          [state[i], state[j]] = [state[j]!, state[i]!];
        }
    H(r.folds[0]!.finalHadamard);
    let leak = 0;
    for (let i = 1; i < N; i += 2) leak += state[i]![0] ** 2 + state[i]![1] ** 2;
    assert.ok(leak <= v(r.ancillaZeroFailureUpperBound) + 1e-12);
    if (cut === n)
      for (let l = 0; l < N / 2; l++) {
        let i = 0;
        for (let j = 1; j < n; j++) if (l & (1 << (n - 1 - j))) i |= 1 << j;
        const theta = (Math.PI * (l + 0.5)) / (N / 2),
          scale = Math.sqrt(v(r.unnormalizedTargetGridNormSquared));
        assert.ok(
          Math.hypot(
            state[i]![0] - (2 + 3 * Math.cos(2 * theta)) / scale,
            state[i]![1] - Math.cos(2 * theta) / scale,
          ) < 1e-12,
        );
      }
  }
  for (let cut = 1; cut <= 4; cut++) replay(cut);
});
