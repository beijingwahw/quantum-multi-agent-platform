import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  compareHvecSameRawBudget,
  type HvecSameBudgetRequest,
} from '../src/research/hvec-same-budget.js';
const make = (rawExecutions: number): HvecSameBudgetRequest => ({
  model: {
    sites: Array.from({ length: 3 }, (_, i) => ({
      id: String(i),
      i: 97,
      x: 1,
      y: 1,
      z: 1,
      denominator: 100,
    })),
    phaseCorrection: true,
    maxDenominatorBits: 128,
  },
  rawExecutions,
  maxPhysicalQubits: 4,
  maxControlledHadamardsPerRun: 6,
  confidenceFailure: { numerator: 5, denominator: 100 },
  maxTotalAbsoluteObservableError: { numerator: 1, denominator: 10 },
});
const f = (x: { numerator: string; denominator: string }) =>
  Number(x.numerator) / Number(x.denominator);
test('same raw executions expose bias-sampling crossover, not an unconditional resource advantage', () => {
  const small = compareHvecSameRawBudget(make(1_000_000));
  const large = compareHvecSameRawBudget(make(100_000_000));
  assert.equal(small.selected, 'conventional-repetition');
  assert.equal(large.selected, 'hvec');
  assert.ok(f(small.hvec.modelAbsoluteBias!) < f(small.baseline.modelAbsoluteBias));
  assert.ok(
    f(small.hvec.samplingAbsoluteErrorUpper!) > f(small.baseline.samplingAbsoluteErrorUpper),
  );
  assert.equal(large.rawExecutionsPerAlternative, 100_000_000);
});
test('extra control, controlled-H count, denominator, and tolerance are hard admission gates', () => {
  const r = make(100_000_000);
  assert.equal(
    compareHvecSameRawBudget({ ...r, maxPhysicalQubits: 3 }).selected,
    'conventional-repetition',
  );
  assert.equal(
    compareHvecSameRawBudget({ ...r, maxControlledHadamardsPerRun: 5 }).hvec.resourceEligible,
    false,
  );
  assert.equal(compareHvecSameRawBudget(make(1)).hvec.samplingAbsoluteErrorUpper, null);
  assert.equal(
    compareHvecSameRawBudget({
      ...r,
      maxTotalAbsoluteObservableError: { numerator: 0, denominator: 1 },
    }).selected,
    'none',
  );
});
test('ratio sampling radius bounds all independent endpoint perturbations inside the simultaneous rectangle', () => {
  const r = compareHvecSameRawBudget(make(1_000_000));
  const e = f(r.baseline.samplingAbsoluteErrorUpper),
    D = f(r.hvec.signedNormalizer);
  const ratio = 1 + f(r.hvec.modelAbsoluteBias!);
  const bound = f(r.hvec.samplingAbsoluteErrorUpper!);
  for (const a of [-e, e])
    for (const b of [-e, e])
      assert.ok(Math.abs((ratio * D + a) / (D + b) - ratio) <= bound + 1e-14);
  assert.ok(f(r.confidenceFailureUpper) <= 0.05);
});
