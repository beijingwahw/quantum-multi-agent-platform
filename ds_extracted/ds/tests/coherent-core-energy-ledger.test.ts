import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateCoherentCoreEnergy as evaluate,
  type CoherentCoreEnergyRequest,
} from '../src/research/coherent-core-energy-ledger.js';
const plus = { numerators: [1, 0, 0] as const, denominator: 1 };
const base: CoherentCoreEnergyRequest = {
  contextId: 'energy',
  program: {
    qubits: 2,
    gates: [{ pauli: 'ZZ', cosNumerator: 3, sinNumerator: 4, denominator: 5 }],
    initialBloch: [plus, plus],
    maxTerms: 100,
    maxIntegerBits: 4096,
  },
  terms: [
    { pauli: 'XI', coefficientNumerator: 3, coefficientDenominator: 1 },
    { pauli: 'IX', coefficientNumerator: -2, coefficientDenominator: 1 },
    { pauli: 'ZZ', coefficientNumerator: 1, coefficientDenominator: 1 },
  ],
  maxTotalWork: 10000,
  maximumEnergyErrorNumerator: 0,
  maximumEnergyErrorDenominator: 1,
};
const p = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
const v = (p: { numerator: string; denominator: string }) =>
  Number(p.numerator) / Number(p.denominator);
test('signed energy combines exact independent observable contractions rather than assignment claims', () => {
  const r = evaluate(base);
  assert.equal(r.exact, true);
  assert.deepEqual(r.estimatedEnergy, p(3, 5));
  assert.deepEqual(r.energyInterval, { lower: p(3, 5), upper: p(3, 5) });
  assert.equal(r.hardAssignmentFeasibilityProved, false);
});
test('truncated signed intervals contain exact energy and charge all weighted error', () => {
  const a = evaluate(base),
    b = evaluate({ ...base, program: { ...base.program, maxTerms: 1 } });
  assert.equal(b.exact, false);
  assert.equal(b.meetsEnergyErrorBudget, false);
  assert.ok(
    v(b.energyInterval.lower) <= v(a.estimatedEnergy) &&
      v(a.estimatedEnergy) <= v(b.energyInterval.upper),
  );
  assert.ok(v(b.energyErrorUpper) > 0);
});
test('duplicate signed observables cancel without observable replay or fabricated energy', () => {
  const r = evaluate({
    ...base,
    terms: [
      { pauli: 'XI', coefficientNumerator: 1, coefficientDenominator: 3 },
      { pauli: 'XI', coefficientNumerator: -1, coefficientDenominator: 3 },
    ],
  });
  assert.equal(r.uniqueNonzeroTerms, 0);
  assert.ok(r.totalWork > 0);
  assert.throws(
    () =>
      evaluate({
        ...base,
        program: { ...base.program, qubits: 129 },
        terms: [{ pauli: 'I'.repeat(129), coefficientNumerator: 0, coefficientDenominator: 1 }],
      }),
    /bounded/,
  );
  assert.deepEqual(r.estimatedEnergy, p(0));
  assert.throws(() => evaluate({ ...base, maxTotalWork: 1 }), /work/i);
});
