import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateFiniteLinkRetryDebitSurvivalLaw } from '../src/research/finite-link-retry-debit-survival-law.js';
test('all fixed latent Bernoulli words independently identify actual stopped debit and survivor count', () => {
  for (const k of [1, 2, 3])
    for (const m of [1, 2, 3])
      for (const n of [1, 2]) {
        const cap = k * m * n;
        if (cap > 12) continue;
        const p = evaluateFiniteLinkRetryDebitSurvivalLaw({
          independentSuccessNumerator: 1,
          independentSuccessDenominator: 2,
          sessionsPerTrial: k,
          attemptsPerSessionCap: m,
          trials: n,
          maximumIntegerBits: 100,
          maximumConvolutionWork: 100000,
        });
        assert.ok(p.certificate);
        const rows = new Map<string, bigint>();
        for (let word = 0; word < 2 ** cap; word++) {
          let issued = 0,
            survived = 0;
          for (let t = 0; t < n; t++) {
            let alive = true;
            for (let j = 0; j < k && alive; j++) {
              let success = false;
              for (let x = 0; x < m && !success; x++) {
                issued++;
                success = (word & (1 << (t * k * m + j * m + x))) !== 0;
              }
              if (!success) alive = false;
            }
            if (alive) survived++;
          }
          const key = issued + ':' + survived;
          rows.set(key, (rows.get(key) ?? 0n) + 1n);
        }
        assert.equal(p.certificate.commonDenominator, String(2 ** cap));
        assert.deepEqual(
          new Map(
            p.certificate.jointRows.map((x) => [
              x.issuedAttempts + ':' + x.survivors,
              BigInt(x.weight),
            ]),
          ),
          rows,
        );
      }
});
test('zero and certain link probability, hard work and bit constraints', () => {
  const r = {
    independentSuccessNumerator: 0,
    independentSuccessDenominator: 2,
    sessionsPerTrial: 2,
    attemptsPerSessionCap: 4,
    trials: 3,
    maximumIntegerBits: 100,
    maximumConvolutionWork: 100000,
  };
  const p = evaluateFiniteLinkRetryDebitSurvivalLaw(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.jointRows.length, 1);
  assert.equal(p.certificate.jointRows[0]?.issuedAttempts, 12);
  assert.equal(p.certificate.jointRows[0]?.survivors, 0);
  const q = evaluateFiniteLinkRetryDebitSurvivalLaw({ ...r, independentSuccessNumerator: 2 });
  assert.ok(q.certificate);
  assert.equal(q.certificate.jointRows[0]?.issuedAttempts, 6);
  assert.equal(q.certificate.jointRows[0]?.survivors, 3);
  assert.equal(
    evaluateFiniteLinkRetryDebitSurvivalLaw({ ...r, maximumIntegerBits: 5 }).status,
    'link-law-integer-budget-withheld',
  );
  assert.equal(
    evaluateFiniteLinkRetryDebitSurvivalLaw({ ...r, maximumConvolutionWork: 1 }).status,
    'link-law-work-withheld',
  );
});

import { verifyFiniteLinkRetryDebitSurvivalLaw } from '../src/research/finite-link-retry-debit-survival-law-replay.js';
test('nonuniform 11/20 link success matches independent slot replay, including capped failure debit', () => {
  for (const k of [1, 2, 3])
    for (const m of [1, 2, 4]) {
      const r = {
        independentSuccessNumerator: 11,
        independentSuccessDenominator: 20,
        sessionsPerTrial: k,
        attemptsPerSessionCap: m,
        trials: 4,
        maximumIntegerBits: 512,
        maximumConvolutionWork: 1000000,
      };
      const p = evaluateFiniteLinkRetryDebitSurvivalLaw(r);
      assert.ok(p.certificate);
      assert.equal(
        verifyFiniteLinkRetryDebitSurvivalLaw(r, p).status,
        'verified-exact-link-retry-debit-survival-law',
      );
      const bad = structuredClone(p);
      bad.certificate.jointRows[0]!.weight = '0';
      assert.equal(verifyFiniteLinkRetryDebitSurvivalLaw(r, bad).status, 'proof-mismatch');
    }
});
