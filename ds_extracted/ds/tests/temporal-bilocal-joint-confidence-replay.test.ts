import assert from 'node:assert/strict';
import { test } from 'node:test';
import { constructIdealBilocalParityStatistics } from '../src/research/temporal-memory-rank.js';
import { certifyTemporalBilocalJointConfidence } from '../src/research/temporal-bilocal-joint-confidence.js';
import { verifyTemporalBilocalJointConfidence } from '../src/research/temporal-bilocal-joint-confidence-replay.js';
test('independent joint rank/parity union replay rejects falsely tightened conditional confidence', () => {
  const table = constructIdealBilocalParityStatistics({
      visibilityNumerators: [10, 10],
      visibilityDenominator: 10,
      zNumerator: 3,
      xNumerator: 4,
      axisDenominator: 5,
    }),
    r = {
      table: { ...table, weights: table.weights.map((row) => row.map((x) => x * 10000)) },
      rankFailureProbability: { numerator: 1, denominator: 100 },
      parityFailureProbability: { numerator: 1, denominator: 100 },
      maximumJointFailureProbability: { numerator: 1, denominator: 50 },
    },
    p = certifyTemporalBilocalJointConfidence(r);
  assert.equal(
    verifyTemporalBilocalJointConfidence(r, p).status,
    'verified-conditional-temporal-bilocal-joint-confidence',
  );
  assert.ok(p.certificate);
  assert.equal(
    verifyTemporalBilocalJointConfidence(r, {
      ...p,
      certificate: { ...p.certificate, jointFailureUpper: { numerator: '1', denominator: '100' } },
    }).status,
    'proof-mismatch',
  );
});
