import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  selectCoherentCoreBudget as select,
  type CoherentCoreBudgetRequest,
} from '../src/research/coherent-core-budget-selection.js';
const plus = { numerators: [1, 0, 0] as const, denominator: 1 };
const base: CoherentCoreBudgetRequest = {
  contextId: 'grid',
  program: {
    qubits: 3,
    gates: [
      { pauli: 'ZZI', cosNumerator: 3, sinNumerator: 4, denominator: 5 },
      { pauli: 'IZZ', cosNumerator: 4, sinNumerator: 3, denominator: 5 },
      { pauli: 'IXI', cosNumerator: 3, sinNumerator: 4, denominator: 5 },
    ],
    initialBloch: [plus, plus, plus],
    maxIntegerBits: 4096,
  },
  terms: [
    { pauli: 'XII', coefficientNumerator: 5, coefficientDenominator: 1 },
    { pauli: 'IXI', coefficientNumerator: 1, coefficientDenominator: 1 },
    { pauli: 'IIX', coefficientNumerator: -2, coefficientDenominator: 1 },
  ],
  termCaps: [1, 2, 4, 8],
  maxReplayWork: 1000,
  maxAnalysisWork: 100000,
  maxDpStates: 1000,
  maxDpTransitions: 100000,
  maximumEnergyErrorNumerator: 0,
  maximumEnergyErrorDenominator: 1,
};
const v = (p: { numerator: string; denominator: string }) =>
  Number(p.numerator) / Number(p.denominator);
test('exact weighted choice DP agrees with brute combinations throughout small budget grid', () => {
  for (let W = 1; W <= 40; W++) {
    const r = select({ ...base, maxReplayWork: W });
    let best = Infinity;
    for (const a of r.candidateEvidence[0]!.choices)
      for (const b of r.candidateEvidence[1]!.choices)
        for (const c of r.candidateEvidence[2]!.choices)
          if (a.work + b.work + c.work <= W)
            best = Math.min(best, v(a.weightedError) + v(b.weightedError) + v(c.weightedError));
    if (best === Infinity) assert.equal(r.status, 'no-feasible-declared-choice');
    else {
      assert.equal(r.status, 'optimal-on-declared-cap-grid');
      assert.ok(Math.abs(v(r.selectedErrorUpper!) - best) < 1e-12);
    }
  }
});
test('actual analysis work cannot be hidden behind the selected replay budget', () => {
  const r = select(base);
  assert.equal(r.meetsEnergyErrorBudget, true);
  assert.ok(r.candidateAnalysisWork > r.selectedReplayWork!);
  assert.throws(() => select({ ...base, maxAnalysisWork: 1 }), /work|budget/i);
  assert.throws(() => select({ ...base, maxDpTransitions: 1 }), /transitions/);
});
