import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileCategoricalPhysicalShotMappingArtifact } from '../src/core/qpu/categorical-physical-shot-mapping-artifact.js';
import { verifyCategoricalPhysicalShotMappingArtifact } from '../src/core/qpu/categorical-physical-shot-mapping-artifact-replay.js';
const physical = {
  qubits: 3,
  edges: [
    [0, 1],
    [1, 2],
  ] as const,
  outcomes: [
    { id: 'a', layout: [0, 1, 2] },
    { id: 'b', layout: [2, 1, 0] },
    { id: 'c', layout: [1, 0, 2] },
  ],
  predictions: [
    {
      id: 'A',
      predictedLayout: [0, 1, 2],
      preparationCost: 1,
      actualOutcomeContinuationCosts: [0, 1, 2],
    },
    {
      id: 'B',
      predictedLayout: [2, 1, 0],
      preparationCost: 0,
      actualOutcomeContinuationCosts: [0, 1, 2],
    },
  ],
  maximumReplayWorkPerPrediction: 10000,
};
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
const r = { physical, confidence, maximumReplayTerms: 1000, criterion: 'minimax-regret' as const };
test('graph-backed robust shot prediction materializes selected physical repairs from independent exact evidence', () => {
  const p = compileCategoricalPhysicalShotMappingArtifact(r);
  assert.equal(p.status, 'verified-categorical-physical-shot-mapping-artifact');
  assert.equal(
    verifyCategoricalPhysicalShotMappingArtifact(r, p).status,
    'verified-categorical-physical-shot-mapping-artifact-replay',
  );
  assert.equal(
    compileCategoricalPhysicalShotMappingArtifact({ ...r, maximumReplayTerms: 1 }).status,
    'categorical-physical-shot-mapping-withheld',
  );
  if (!p.artifact) return;
  assert.equal(
    verifyCategoricalPhysicalShotMappingArtifact(r, {
      ...p,
      artifact: { ...p.artifact, repairs: p.artifact.repairs.slice(1) },
    }).status,
    'proof-mismatch',
  );
});
