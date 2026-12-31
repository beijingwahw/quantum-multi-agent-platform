import assert from 'node:assert/strict';
import { test } from 'node:test';
import { constructIdealBilocalParityStatistics } from '../src/research/temporal-memory-rank.js';
import { certifyTemporalBilocalJointConfidence } from '../src/research/temporal-bilocal-joint-confidence.js';
test('explicit rank and parity failure allocation uses union bound without assuming test independence', () => {
  const table = constructIdealBilocalParityStatistics({
    visibilityNumerators: [10, 10],
    visibilityDenominator: 10,
    zNumerator: 3,
    xNumerator: 4,
    axisDenominator: 5,
  });
  const r = {
      table: { ...table, weights: table.weights.map((row) => row.map((x) => x * 10000)) },
      rankFailureProbability: { numerator: 1, denominator: 100 },
      parityFailureProbability: { numerator: 1, denominator: 100 },
      maximumJointFailureProbability: { numerator: 1, denominator: 50 },
    },
    p = certifyTemporalBilocalJointConfidence(r);
  assert.equal(p.status, 'certified-conditional-temporal-bilocal-joint-confidence');
  assert.deepEqual(p.certificate?.jointFailureUpper, { numerator: '1', denominator: '50' });
  assert.equal(p.certificate?.statisticIndependenceAssumed, false);
  assert.equal(
    certifyTemporalBilocalJointConfidence({
      ...r,
      maximumJointFailureProbability: { numerator: 1, denominator: 100 },
    }).status,
    'temporal-joint-confidence-budget-withheld',
  );
});
