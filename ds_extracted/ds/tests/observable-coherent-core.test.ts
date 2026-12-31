import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateObservableCoherentCore as evaluate,
  type ObservableCoherentCoreRequest,
} from '../src/research/observable-coherent-core.js';
const p = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
const plus = { numerators: [1, 0, 0] as const, denominator: 1 },
  zero = { numerators: [0, 0, 1] as const, denominator: 1 };
const base: ObservableCoherentCoreRequest = {
  contextId: 'core',
  qubits: 3,
  observable: 'ZII',
  gates: [
    { pauli: 'IZZ', cosNumerator: 3, sinNumerator: 4, denominator: 5 },
    { pauli: 'ZZI', cosNumerator: 3, sinNumerator: 4, denominator: 5 },
  ],
  initialBloch: [zero, plus, plus],
  maxTerms: 100,
  maxWork: 10000,
  maxIntegerBits: 4096,
  maximumObservableErrorNumerator: 0,
  maximumObservableErrorDenominator: 1,
};
test('commuting interactions do not cause unnecessary observable-core expansion', () => {
  const r = evaluate(base);
  assert.deepEqual(r.coreQubits, [0]);
  assert.deepEqual(r.activeGateIndices, []);
  assert.deepEqual(r.estimate, p(1));
});
test('rational Pauli rotation exact Heisenberg sign and cancellation', () => {
  const r = evaluate({
    ...base,
    qubits: 1,
    observable: 'Z',
    initialBloch: [{ numerators: [0, 1, 0], denominator: 1 }],
    gates: [{ pauli: 'X', cosNumerator: 3, sinNumerator: 4, denominator: 5 }],
  });
  assert.deepEqual(r.estimate, p(4, 5));
  assert.equal(r.retainedTerms, 2);
  const a = evaluate({
    ...base,
    qubits: 1,
    observable: 'Z',
    initialBloch: [zero],
    gates: [
      { pauli: 'X', cosNumerator: 3, sinNumerator: 4, denominator: 5 },
      { pauli: 'X', cosNumerator: 3, sinNumerator: -4, denominator: 5 },
    ],
  });
  assert.deepEqual(a.estimate, p(1));
  assert.equal(a.retainedTerms, 1);
});
test('truncation keeps a conservative operator envelope and cannot report exactness', () => {
  const req = {
    ...base,
    observable: 'XII',
    gates: [
      { pauli: 'IXI', cosNumerator: 3, sinNumerator: 4, denominator: 5 },
      { pauli: 'ZZI', cosNumerator: 3, sinNumerator: 4, denominator: 5 },
    ],
    initialBloch: [plus, plus, plus],
  };
  const a = evaluate(req),
    b = evaluate({ ...req, maxTerms: 1 });
  const value = (x: { numerator: string; denominator: string }) =>
    Number(x.numerator) / Number(x.denominator);
  assert.equal(b.exact, false);
  assert.equal(b.meetsErrorBudget, false);
  assert.ok(
    value(b.observableInterval.lower) <= value(a.estimate) &&
      value(a.estimate) <= value(b.observableInterval.upper),
  );
  assert.throws(() => evaluate({ ...req, maxWork: 1 }), /work budget/);
});
