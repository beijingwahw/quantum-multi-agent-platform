import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateFtLocationRisk } from '../src/research/ft-location-risk-envelope.js';
const r = {
  contextId: 'compiled-schedule',
  groups: [{ id: 'code', blocks: 2, rounds: 1, failureNumerator: 1, failureDenominator: 10 }],
  targetNumerator: 19,
  targetDenominator: 100,
  independentLocations: true,
  maxRationalBits: 128,
  maxPowerBits: 128,
};
const f = (numerator: number, denominator: number) => ({
  numerator: String(numerator),
  denominator: String(denominator),
});
test('equal per-location failure probabilities do not imply independent logical failure', () => {
  const a = evaluateFtLocationRisk(r);
  assert.equal(a.event, 'at-least-one-declared-location-fault');
  assert.equal(a.decodedLogicalFailureInferred, false);
  assert.deepEqual(a.arbitraryDependence.lower, f(1, 10));
  assert.deepEqual(a.arbitraryDependence.upper, f(1, 5));
  assert.equal(a.arbitraryDependence.decision, 'undetermined');
  assert.deepEqual(a.independentLocations.exactFailure, f(19, 100));
  assert.equal(a.independentLocations.decision, 'guaranteed-under-declared-model');
});
test('equal wall rounds with different block exposure and exact large counts are distinct', () => {
  const a = evaluateFtLocationRisk({
    ...r,
    groups: [{ ...r.groups[0]!, blocks: Number.MAX_SAFE_INTEGER, rounds: 2 }],
    independentLocations: true,
  });
  assert.equal(a.locationCount, '18014398509481982');
  assert.deepEqual(a.arbitraryDependence.upper, f(1, 1));
  assert.equal(a.independentLocations.status, 'budget-exceeded');
  assert.equal(a.independentLocations.exactFailure, null);
  const zero = evaluateFtLocationRisk({ ...r, groups: [{ ...r.groups[0]!, blocks: 0 }] });
  assert.equal(zero.locationCount, '0');
  assert.deepEqual(zero.arbitraryDependence.upper, f(0, 1));
});
test('factory event marginals add conservatively and independence is never inferred', () => {
  const a = evaluateFtLocationRisk({
    ...r,
    groups: [
      ...r.groups,
      { id: 'T factory', blocks: 1, rounds: 2, failureNumerator: 1, failureDenominator: 100 },
    ],
    independentLocations: false,
  });
  assert.deepEqual(a.arbitraryDependence.upper, f(11, 50));
  assert.equal(a.independentLocations.status, 'not-assumed');
  assert.equal(a.independentLocations.exactFailure, null);
  assert.throws(
    () => evaluateFtLocationRisk({ ...r, groups: [...r.groups, r.groups[0]!] }),
    /duplicate/,
  );
});
test('small mixed location families replay exact all-outcome enumeration independently', () => {
  for (let i = 0; i < 40; i++) {
    const groups = [
      {
        id: 'block',
        blocks: 1 + (i % 2),
        rounds: 1 + (i % 3),
        failureNumerator: i % 4,
        failureDenominator: 5,
      },
      { id: 'factory', blocks: 1, rounds: i % 3, failureNumerator: i % 3, failureDenominator: 7 },
    ];
    const numerators = groups.flatMap((g) =>
      Array.from({ length: g.blocks * g.rounds }, () => BigInt(g.failureNumerator)),
    );
    const denominators = groups.flatMap((g) =>
      Array.from({ length: g.blocks * g.rounds }, () => BigInt(g.failureDenominator)),
    );
    let fail = 0n,
      total = 0n;
    for (let w = 0; w < 1 << numerators.length; w++) {
      let mass = 1n;
      for (let q = 0; q < numerators.length; q++)
        mass *= w & (1 << q) ? numerators[q]! : denominators[q]! - numerators[q]!;
      total += mass;
      if (w !== 0) fail += mass;
    }
    const actual = evaluateFtLocationRisk({ ...r, groups }).independentLocations.exactFailure!;
    assert.equal(BigInt(actual.numerator) * total, fail * BigInt(actual.denominator));
  }
});
