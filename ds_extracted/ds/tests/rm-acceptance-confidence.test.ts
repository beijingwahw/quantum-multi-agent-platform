import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyRmAcceptanceConfidence,
  type RmAcceptanceConfidenceRequest,
} from '../src/research/rm-acceptance-confidence.js';
const r: RmAcceptanceConfidenceRequest = {
  attempts: 100,
  passed: 100,
  alpha: { numerator: 1, denominator: 20 },
  precisionBits: 32,
  maxIntegerBits: 4096,
  maxWork: 100000,
  assumptions: {
    attemptCountFixed: true,
    allAttemptsRecorded: true,
    independentStationaryBlocks: true,
    idealIndependentInputPhaseErrors: true,
  },
};
test('all-pass exact dyadic CP bracket encloses the cited RM confidence endpoint and error bound', () => {
  const e = certifyRmAcceptanceConfidence(r);
  assert.equal(e.status, 'certified');
  const c = e.certificate;
  assert.ok(c);
  const lo = BigInt(c.dyadicBracket.lowerNumerator),
    hi = BigInt(c.dyadicBracket.upperNumerator),
    d = BigInt(c.dyadicBracket.denominator);
  assert.ok(20n * lo ** 100n <= d ** 100n);
  assert.ok(20n * hi ** 100n > d ** 100n);
  const upper =
    Number(c.conditionalLogicalErrorUpper.numerator) /
    Number(c.conditionalLogicalErrorUpper.denominator);
  assert.ok(upper > 1e-6 && upper < 1.02e-6);
  assert.equal(
    certifyRmAcceptanceConfidence({ ...r, maxWork: 1 }).status,
    'confidence-budget-exhausted',
  );
  assert.equal(
    certifyRmAcceptanceConfidence({
      ...r,
      assumptions: { ...r.assumptions, allAttemptsRecorded: false },
    }).status,
    'assumptions-not-established',
  );
  assert.deepEqual(
    certifyRmAcceptanceConfidence({ ...r, passed: 0 }).certificate?.conditionalLogicalErrorUpper,
    { numerator: '1', denominator: '2' },
  );
});
test('small exact binomial populations satisfy one-sided coverage on a rational acceptance grid', () => {
  const M = 6,
    S = 16n,
    alpha = { numerator: 1, denominator: 10 };
  const lower = Array.from(
    { length: M + 1 },
    (_, passed) =>
      certifyRmAcceptanceConfidence({ ...r, attempts: M, passed, alpha, precisionBits: 8 })
        .certificate!.acceptanceLower,
  );
  for (let k = 0n; k <= S; k++) {
    let choose = 1n,
      failure = 0n;
    for (let x = 0; x <= M; x++) {
      if (BigInt(lower[x]!.numerator) * S > k * BigInt(lower[x]!.denominator))
        failure += choose * k ** BigInt(x) * (S - k) ** BigInt(M - x);
      if (x < M) choose = (choose * BigInt(M - x)) / BigInt(x + 1);
    }
    assert.ok(failure * 10n <= S ** BigInt(M));
  }
});
