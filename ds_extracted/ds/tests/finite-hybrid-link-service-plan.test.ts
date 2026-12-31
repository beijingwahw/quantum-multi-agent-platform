import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeFiniteHybridLinkService,
  type FiniteHybridLinkServiceRequest,
} from '../src/research/finite-hybrid-link-service-plan.js';
import { verifyFiniteHybridLinkService } from '../src/research/finite-hybrid-link-service-plan-replay.js';
import { evaluateFiniteLinkRetryDebitSurvivalLaw } from '../src/research/finite-link-retry-debit-survival-law.js';
const outcome = (issuedAttempts: number, lossNumerator: string, lossDenominator = '1') => ({
  issuedAttempts,
  weight: '1',
  lossNumerator,
  lossDenominator,
});
const base: FiniteHybridLinkServiceRequest = {
  horizon: 2,
  capacity: 4,
  initialBalance: 4,
  maxRationalBits: 256,
  maximumWork: 100000,
  accounting: 'booked',
  allowedRetryCaps: [4],
  grants: [{ amount: 0, weight: '1' }],
  workloads: [
    {
      id: 'x',
      weight: '1',
      actions: [
        { id: 'local', retryCap: null, reservation: 0, outcomes: [outcome(0, '1')] },
        { id: 'remote4', retryCap: 4, reservation: 4, outcomes: [outcome(1, '0')] },
        { id: 'remote2', retryCap: 2, reservation: 2, outcomes: [outcome(1, '1', '4')] },
      ],
    },
  ],
};
const check = (r: FiniteHybridLinkServiceRequest) => {
  const p = optimizeFiniteHybridLinkService(r);
  assert.ok(p.certificate);
  assert.equal(
    verifyFiniteHybridLinkService(r, p).status,
    'verified-finite-hybrid-link-service-policy',
  );
  return p;
};
test('fixed caps and actual-use accounting separately alter admissibility and optimal finite loss', () => {
  const a = check(base),
    b = check({ ...base, accounting: 'settled' }),
    c = check({ ...base, allowedRetryCaps: [2, 4] }),
    d = check({ ...base, accounting: 'settled', allowedRetryCaps: [2, 4] });
  assert.deepEqual(a.certificate.initial.loss, { numerator: '1', denominator: '1' });
  assert.deepEqual(b.certificate.initial.loss, { numerator: '1', denominator: '1' });
  assert.deepEqual(c.certificate.initial.loss, { numerator: '1', denominator: '2' });
  assert.deepEqual(d.certificate.initial.loss, { numerator: '1', denominator: '4' });
  assert.equal(
    d.certificate.decisions.find((x) => x.remaining === 2 && x.balance === 1)?.actionId,
    'local',
  );
  assert.equal(
    d.certificate.decisions.find((x) => x.remaining === 2 && x.balance === 4)?.actionId,
    'remote4',
  );
  const bad = structuredClone(d);
  bad.certificate.decisions[0]!.actionId = 'remote4';
  assert.equal(
    verifyFiniteHybridLinkService({ ...base, accounting: 'settled', allowedRetryCaps: [2, 4] }, bad)
      .status,
    'proof-mismatch',
  );
});
test('settled contract preserves balance for future admitted jobs without charging unissued attempts', () => {
  const r = { ...base, horizon: 3, capacity: 8, initialBalance: 8 },
    a = check(r),
    b = check({ ...r, accounting: 'settled' });
  assert.deepEqual(a.certificate.initial.loss, { numerator: '1', denominator: '1' });
  assert.deepEqual(b.certificate.initial.loss, { numerator: '0', denominator: '1' });
  assert.deepEqual(a.certificate.initial.attempts, { numerator: '2', denominator: '1' });
  assert.deepEqual(b.certificate.initial.attempts, { numerator: '3', denominator: '1' });
  assert.deepEqual(b.certificate.initial.reserved, { numerator: '12', denominator: '1' });
});
test('stochastic link debit survival correlation and grant menus preserve the booked-policy emulation inequality', () => {
  const menu = (cap: number) => {
    const law = evaluateFiniteLinkRetryDebitSurvivalLaw({
      independentSuccessNumerator: 11,
      independentSuccessDenominator: 20,
      sessionsPerTrial: 2,
      attemptsPerSessionCap: cap,
      trials: 2,
      maximumIntegerBits: 512,
      maximumConvolutionWork: 1000000,
    });
    assert.ok(law.certificate);
    return {
      id: 'link' + cap,
      retryCap: cap,
      reservation: law.certificate.maximumReservation,
      outcomes: law.certificate.jointRows.map((x) => ({
        issuedAttempts: x.issuedAttempts,
        weight: x.weight,
        lossNumerator: String(2 - x.survivors),
        lossDenominator: '2',
      })),
    };
  };
  const r: FiniteHybridLinkServiceRequest = {
    ...base,
    capacity: 16,
    initialBalance: 12,
    horizon: 3,
    grants: [
      { amount: 0, weight: '3' },
      { amount: 4, weight: '1' },
    ],
    workloads: [
      {
        id: 'x',
        weight: '2',
        actions: [
          { id: 'local', retryCap: null, reservation: 0, outcomes: [outcome(0, '3', '4')] },
          menu(1),
          menu(2),
          menu(4),
        ],
      },
      {
        id: 'y',
        weight: '1',
        actions: [
          { id: 'direct', retryCap: null, reservation: 0, outcomes: [outcome(0, '1', '10')] },
          menu(4),
        ],
      },
    ],
  };
  const a = check(r),
    b = check({ ...r, accounting: 'settled' }),
    c = check({ ...r, allowedRetryCaps: [1, 2, 4] }),
    d = check({ ...r, accounting: 'settled', allowedRetryCaps: [1, 2, 4] });
  const le = (x: typeof a, y: typeof a) =>
    BigInt(x.certificate.initial.loss.numerator) * BigInt(y.certificate.initial.loss.denominator) <=
    BigInt(y.certificate.initial.loss.numerator) * BigInt(x.certificate.initial.loss.denominator);
  assert.ok(le(b, a));
  assert.ok(le(c, a));
  assert.ok(le(d, b));
  assert.ok(le(d, c));
  assert.equal(
    optimizeFiniteHybridLinkService({ ...r, maximumWork: 1 }).status,
    'hybrid-service-work-withheld',
  );
});
test('entry reservation constraint reoptimizes only observed initial decision, not future value layers', () => {
  const plain = check({ ...base, accounting: 'settled', allowedRetryCaps: [2, 4] });
  const restricted = check({
    ...base,
    accounting: 'settled',
    allowedRetryCaps: [2, 4],
    entryConstraint: { workloadId: 'x', maximumReservation: 3 },
  });
  assert.deepEqual(
    restricted.certificate.valueLayers.slice(0, -1),
    plain.certificate.valueLayers.slice(0, -1),
  );
  assert.equal(restricted.certificate.observedEntry?.actionId, 'remote2');
  assert.deepEqual(restricted.certificate.observedEntry?.value.loss, {
    numerator: '1',
    denominator: '2',
  });
  assert.deepEqual(plain.certificate.initial.loss, { numerator: '1', denominator: '4' });
});
