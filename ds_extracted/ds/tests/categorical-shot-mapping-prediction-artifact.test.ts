import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileCategoricalShotMappingPredictionArtifact } from '../src/core/qpu/categorical-shot-mapping-prediction-artifact.js';
import { verifyCategoricalShotMappingPredictionArtifact } from '../src/core/qpu/categorical-shot-mapping-prediction-artifact-replay.js';
const confidence = {
  modelId: 'branch-population',
  outcomes: ['a', 'b', 'c'],
  shots: Array.from({ length: 12 }, (_, i) => ({ id: String(i), outcomeId: i < 8 ? 'a' : 'b' })),
  assumption: 'fixed-iid-categorical-outcome-shots' as const,
  alphaPerEndpoint: { numerator: '1', denominator: '120' },
  maximumFamilyAlpha: { numerator: '1', denominator: '20' },
  gridBits: 8,
  maxIntegerBits: 10000,
  maximumWork: 100000,
};
const r = {
  confidence,
  maximumReplayTerms: 1000,
  alternatives: [
    { id: 'A', actualOutcomeCosts: [1, 8, 4] },
    { id: 'B', actualOutcomeCosts: [5, 2, 6] },
    { id: 'C', actualOutcomeCosts: [4, 4, 4] },
  ],
  criterion: 'minimax-cost' as const,
};
test('complete categorical shot confidence feeds independently verified robust precompiled route prediction', () => {
  const p = compileCategoricalShotMappingPredictionArtifact(r);
  assert.equal(p.status, 'verified-categorical-shot-mapping-prediction-artifact');
  assert.equal(
    verifyCategoricalShotMappingPredictionArtifact(r, p).status,
    'verified-categorical-shot-mapping-prediction-artifact-replay',
  );
  assert.equal(
    compileCategoricalShotMappingPredictionArtifact({ ...r, maximumReplayTerms: 1 }).status,
    'categorical-shot-mapping-prediction-withheld',
  );
  assert.equal(
    verifyCategoricalShotMappingPredictionArtifact({ ...r, criterion: 'minimax-regret' }, p).status,
    'proof-mismatch',
  );
});
