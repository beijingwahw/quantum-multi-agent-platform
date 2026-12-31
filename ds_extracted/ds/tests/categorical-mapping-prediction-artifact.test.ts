import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileCategoricalMappingPredictionArtifact } from '../src/core/qpu/categorical-mapping-prediction-artifact.js';
import { verifyCategoricalMappingPredictionArtifact } from '../src/core/qpu/categorical-mapping-prediction-artifact-replay.js';
const model = {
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
test('verified categorical prediction plan chooses only original declared alternative and criterion', () => {
  const r = { model, criterion: 'minimax-cost' as const },
    p = compileCategoricalMappingPredictionArtifact(r);
  assert.equal(p.status, 'verified-categorical-mapping-prediction-artifact');
  assert.equal(
    verifyCategoricalMappingPredictionArtifact(r, p).status,
    'verified-categorical-mapping-prediction-artifact-replay',
  );
  assert.equal(
    verifyCategoricalMappingPredictionArtifact({ ...r, criterion: 'minimax-regret' }, p).status,
    'proof-mismatch',
  );
  if (!p.artifact) return;
  assert.equal(
    verifyCategoricalMappingPredictionArtifact(r, {
      ...p,
      artifact: {
        ...p.artifact,
        selectedAlternative: { ...p.artifact.selectedAlternative, actualOutcomeCosts: [0, 0, 0] },
      },
    }).status,
    'proof-mismatch',
  );
});
