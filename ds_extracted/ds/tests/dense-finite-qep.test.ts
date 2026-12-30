import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateDenseFiniteQep as f } from '../src/research/dense-finite-qep.js';
const base = {
  qubits: 1,
  flipPauli: 'Y',
  terms: [
    { id: 'x', pauli: 'X', coefficient: 0.4 },
    { id: 'z', pauli: 'Z', coefficient: -0.7 },
  ],
  outputId: 'z',
  rounds: 3,
  coupling: 0.8,
  ancillaGap: 1.6,
  interactionTime: 1.2,
  probeHalfWidth: 0.2,
};
test('actual noncommuting X/Z controls reproduce independent qubit eigenpair formula', () => {
  const r = f(base),
    a = base.terms[0]!.coefficient,
    b = base.terms[1]!.coefficient,
    E = Math.hypot(a, b);
  const q = (e: number) => {
    const omega = Math.hypot(e - base.ancillaGap / 2, base.coupling);
    return ((base.coupling * Math.sin(base.interactionTime * omega)) / omega) ** 2;
  };
  let p = 0.5;
  for (let i = 0; i < base.rounds; i++) p = (1 - q(E)) * p + q(-E) * (1 - p);
  assert.ok(Math.abs(r.terms[0]!.expectation - ((2 * p - 1) * a) / E) < 1e-12);
  assert.ok(Math.abs(r.output - ((2 * p - 1) * b) / E) < 1e-12);
  assert.ok(r.maxUnitarityResidual < 1e-12 && r.maxTraceResidual < 1e-12);
});
test('two probes for noncommuting Pauli controls agree with independent numerical field-averaged finite differences', () => {
  const base2 = {
    ...base,
    qubits: 2,
    flipPauli: 'XI',
    terms: [
      { id: 'out', pauli: 'ZI', coefficient: 0.34 },
      { id: 'complex', pauli: 'YZ', coefficient: -0.52 },
      { id: 'bond', pauli: 'ZX', coefficient: 0.76 },
    ],
    outputId: 'out',
    rounds: 2,
  };
  const a = f(base2),
    n = 40,
    h = 1e-5;
  for (const [j] of base2.terms.entries()) {
    let integration = 0;
    for (let k = 0; k <= n; k++) {
      const probe = -base2.probeHalfWidth + (2 * base2.probeHalfWidth * k) / n;
      function value(sign: number) {
        return f({
          ...base2,
          terms: base2.terms.map((t, i) => ({
            ...t,
            coefficient: t.coefficient + (i === 0 ? probe : 0) + (i === j ? sign * h : 0),
          })),
        }).output;
      }
      integration +=
        ((k === 0 || k === n ? 1 : k % 2 === 0 ? 2 : 4) * (value(1) - value(-1))) / (2 * h);
    }
    assert.ok(Math.abs(a.terms[j]!.fieldAveragedOutputDerivative - integration / (3 * n)) < 2e-8);
  }
});
test('termwise anticommutation is mandatory even at zero coefficient', () => {
  assert.throws(
    () => f({ ...base, terms: [...base.terms, { id: 'bad', pauli: 'Y', coefficient: 0 }] }),
    /anticommutation/,
  );
  assert.throws(() => f({ ...base, qubits: 4 }), /Invalid bounded/);
});
