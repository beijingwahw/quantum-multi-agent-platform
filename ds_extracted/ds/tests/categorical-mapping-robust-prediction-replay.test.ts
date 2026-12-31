import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCategoricalMappingRobustPrediction } from '../src/research/categorical-mapping-robust-prediction.js';
import { verifyCategoricalMappingRobustPrediction } from '../src/research/categorical-mapping-robust-prediction-replay.js';
const r = {
  denominator: 10,
  outcomes: [
    { id: 'a', lowerNumerator: 1, upperNumerator: 5 },
    { id: 'b', lowerNumerator: 2, upperNumerator: 6 },
    { id: 'c', lowerNumerator: 0, upperNumerator: 7 },
  ],
  alternatives: [
    { id: 'A', actualOutcomeCosts: [1, 8, 4] },
    { id: 'B', actualOutcomeCosts: [5, 2, 6] },
    { id: 'C', actualOutcomeCosts: [4, 4, 4] },
  ],
};
test('independent pairwise exchange proof rejects feasible but suboptimal mass witness and omitted regret challenger', () => {
  const p = certifyCategoricalMappingRobustPrediction(r);
  assert.equal(
    verifyCategoricalMappingRobustPrediction(r, p).status,
    'verified-categorical-mapping-robust-prediction',
  );
  const rows = structuredClone(p.alternatives);
  rows[0]!.worstCost = { masses: [5, 2, 3], numerator: '33' };
  assert.equal(
    verifyCategoricalMappingRobustPrediction(r, { ...p, alternatives: rows }).status,
    'proof-mismatch',
  );
  const fewer = structuredClone(p.alternatives);
  fewer[0]!.regretByChallenger.pop();
  assert.equal(
    verifyCategoricalMappingRobustPrediction(r, { ...p, alternatives: fewer }).status,
    'proof-mismatch',
  );
});
