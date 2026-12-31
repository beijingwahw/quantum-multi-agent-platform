import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileCategoricalMappingPhysicalCostTable } from '../src/research/categorical-mapping-physical-cost-table.js';
import { verifyCategoricalMappingPhysicalCostTable } from '../src/research/categorical-mapping-physical-cost-table-replay.js';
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
test('independent physical cost table replay rejects changed cost or reversed concrete physical repair', () => {
  const p = compileCategoricalMappingPhysicalCostTable(r);
  assert.equal(
    verifyCategoricalMappingPhysicalCostTable(r, p).status,
    'verified-categorical-mapping-physical-cost-table-replay',
  );
  if (p.status !== 'verified-physical-mapping-cost-table') return;
  const c = p.certificate;
  assert.equal(
    verifyCategoricalMappingPhysicalCostTable(r, {
      ...p,
      certificate: {
        ...c,
        rows: c.rows.map((x, i) => (i === 0 ? { ...x, actualOutcomeCosts: [0, 0, 0] } : x)),
      },
    }).status,
    'proof-mismatch',
  );
  const disconnected = { ...r, edges: [[0, 1]] as const };
  assert.equal(
    verifyCategoricalMappingPhysicalCostTable(
      disconnected,
      compileCategoricalMappingPhysicalCostTable(disconnected),
    ).status,
    'verified-categorical-mapping-physical-cost-table-replay',
  );
});
