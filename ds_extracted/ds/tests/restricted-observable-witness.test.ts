import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateRestrictedObservableWitness } from '../src/research/restricted-observable-witness.js';
const base = {
  visibleCoupling: 4,
  extraCoupling: 3,
  failureNumerator: 1,
  failureDenominator: 20,
  maxShots: 1000,
  maxPowerBits: 10000,
};
test('restricted two- and three-level characteristic functions agree until a zero spectral line is exposed', () => {
  const r = evaluateRestrictedObservableWitness(base);
  assert.deepEqual(r.qutritZeroWeight, { numerator: '9', denominator: '25' });
  assert.deepEqual(r.qutritEachNonzeroLineWeight, { numerator: '8', denominator: '25' });
  assert.equal(r.squaredSpectralRadius, '25');
  assert.equal(r.minimumShots, 7);
  assert.equal(r.originalThreeDirectionCharacteristicEquality, true);
  assert.equal(r.absenceProvesTwoLevels, false);
  assert.equal(
    evaluateRestrictedObservableWitness({ ...base, extraCoupling: 0 }).status,
    'no-distinguishing-line',
  );
  assert.equal(
    evaluateRestrictedObservableWitness({ ...base, visibleCoupling: 0 }).minimumShots,
    1,
  );
});
test('exact failure threshold includes equality and separates insufficient shots from arithmetic budget', () => {
  const b = {
    ...base,
    visibleCoupling: 1,
    extraCoupling: 1,
    failureNumerator: 1,
    failureDenominator: 16,
  };
  assert.equal(evaluateRestrictedObservableWitness(b).minimumShots, 4);
  assert.equal(
    evaluateRestrictedObservableWitness({ ...b, maxShots: 3 }).status,
    'shot-budget-insufficient',
  );
  assert.equal(
    evaluateRestrictedObservableWitness({ ...b, maxPowerBits: 2 }).status,
    'arithmetic-budget-exceeded',
  );
});
test('seeded small integer tilt census matches direct repeated rational products', () => {
  for (let a = 1; a <= 8; a++)
    for (let b = 1; b <= 8; b++) {
      let m = 1n,
        d = 1n,
        shots = 0;
      const total = BigInt(a * a + b * b);
      while (20n * m > d) {
        m *= BigInt(a * a);
        d *= total;
        shots++;
      }
      assert.equal(
        evaluateRestrictedObservableWitness({ ...base, visibleCoupling: a, extraCoupling: b })
          .minimumShots,
        shots,
      );
    }
});
