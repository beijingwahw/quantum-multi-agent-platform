import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileCategoricalPlannedPhysicalMappingArtifact } from '../src/core/qpu/categorical-planned-physical-mapping-artifact.js';
import { verifyCategoricalPlannedPhysicalMappingArtifact } from '../src/core/qpu/categorical-planned-physical-mapping-artifact-replay.js';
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
const r = {
  planned: {
    design: {
      outcomeCount: 3,
      candidateShotCounts: [12],
      alphaPerEndpoint: confidence.alphaPerEndpoint,
      maximumFamilyAlpha: confidence.maximumFamilyAlpha,
      gridBits: 8,
      maxIntegerBits: 10000,
      maximumWork: 100000,
      targetWidthUnits: 256,
    },
    maximumReplayTerms: 100000,
    maximumPlannedShots: 12,
  },
  observed: {
    physical,
    confidence,
    maximumReplayTerms: 1000,
    criterion: 'minimax-regret' as const,
  },
};
test('prospective categorical shot design is bound to actual supplied count and observed confidence proof', () => {
  const p = compileCategoricalPlannedPhysicalMappingArtifact(r);
  assert.equal(p.status, 'verified-categorical-planned-physical-mapping-artifact');
  assert.equal(
    verifyCategoricalPlannedPhysicalMappingArtifact(r, p).status,
    'verified-categorical-planned-physical-mapping-artifact-replay',
  );
  const fewer = {
    ...r,
    observed: { ...r.observed, confidence: { ...confidence, shots: confidence.shots.slice(1) } },
  };
  assert.equal(
    compileCategoricalPlannedPhysicalMappingArtifact(fewer).status,
    'categorical-planned-physical-mapping-withheld',
  );
  assert.equal(verifyCategoricalPlannedPhysicalMappingArtifact(fewer, p).status, 'proof-mismatch');
});
