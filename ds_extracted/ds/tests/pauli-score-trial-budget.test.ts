import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePauliScoreTrialBudget } from '../src/research/pauli-score-trial-budget.js';
const base = {
  contextId: 'declared-score',
  qubits: 1,
  terms: [
    { pauli: 'I', numerator: 1, denominator: 2 },
    { pauli: 'Z', numerator: -1, denominator: 2 },
  ],
  gapNumerator: 1,
  gapDenominator: 4,
  securityParameter: 1,
  maxTrials: 2000,
  maxIntegerBits: 256,
};
test('dyadic score has exact sampler mass, normalized gap, trial count and threshold', () => {
  const r = evaluatePauliScoreTrialBudget(base);
  assert.equal(r.normalizationPowerOfTwo, '1');
  assert.equal(r.l1RoundingError.numerator, '0');
  assert.equal(r.dummyWeightNumerator, '0');
  assert.deepEqual(r.normalizedGap, { numerator: '1', denominator: '4' });
  assert.equal(r.requiredTrials, '1024');
  assert.deepEqual(r.idealThreshold, { numerator: '5', denominator: '16' });
  assert.equal(r.minimumWins, '320');
  assert.equal(r.status, 'within-trial-budget');
  assert.equal(r.scoreGapProven, false);
  assert.equal(r.cryptographicSoundnessCertified, false);
});
test('non-dyadic rounding is toward zero and retains exact error budget and dummy mass', () => {
  const r = evaluatePauliScoreTrialBudget({
    ...base,
    terms: [
      { pauli: 'X', numerator: 1, denominator: 3 },
      { pauli: 'Y', numerator: -5, denominator: 7 },
    ],
  });
  const error = r.l1RoundingError;
  assert.ok(64n * BigInt(error.numerator) <= BigInt(error.denominator));
  assert.equal(r.normalizationPowerOfTwo, '2');
  assert.ok(BigInt(r.roundedTerms[0]!.gridUnits) >= 0n);
  assert.ok(BigInt(r.roundedTerms[1]!.gridUnits) <= 0n);
  assert.equal(
    r.roundedTerms.reduce(
      (s, t) => s + BigInt(t.sampleWeightNumerator),
      BigInt(r.dummyWeightNumerator),
    ),
    BigInt(r.samplerDenominator),
  );
  assert.equal(r.status, 'trial-budget-exceeded');
});
test('score identity canonicalizes ordering and malformed assumptions never certify', () => {
  const r = evaluatePauliScoreTrialBudget(base);
  assert.deepEqual(
    r,
    evaluatePauliScoreTrialBudget({ ...base, terms: base.terms.slice().reverse() }),
  );
  assert.throws(
    () => evaluatePauliScoreTrialBudget({ ...base, gapNumerator: 2 }),
    /Invalid bounded/,
  );
  assert.throws(
    () => evaluatePauliScoreTrialBudget({ ...base, terms: [...base.terms, base.terms[0]!] }),
    /duplicate/,
  );
});
