import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileCategoricalMappingPhysicalCostTable } from '../src/research/categorical-mapping-physical-cost-table.js';
const r = {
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
test('graph-backed predicted-to-actual layout table includes exact repair and declared route costs', () => {
  const p = compileCategoricalMappingPhysicalCostTable(r);
  assert.equal(p.status, 'verified-physical-mapping-cost-table');
  assert.deepEqual(
    p.certificate?.rows.map((x) => x.actualOutcomeCosts),
    [
      [1, 5, 4],
      [3, 1, 4],
    ],
  );
  assert.equal(
    compileCategoricalMappingPhysicalCostTable({ ...r, maximumReplayWorkPerPrediction: 1 }).status,
    'physical-mapping-cost-table-withheld',
  );
  assert.equal(
    compileCategoricalMappingPhysicalCostTable({ ...r, edges: [[0, 1]] as const }).status,
    'no-complete-physical-prediction-alternative',
  );
});
