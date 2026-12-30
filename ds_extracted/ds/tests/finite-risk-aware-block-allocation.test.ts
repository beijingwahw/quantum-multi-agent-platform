import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeFiniteRiskAwareBlockAllocation } from '../src/research/finite-risk-aware-block-allocation.js';
const f = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
test('exact capacity and risk constrained block menu chooses smallest feasible physical footprint', () => {
  const r = {
      logicalQubits: 3,
      processors: [
        { id: 'A', capacity: 16 },
        { id: 'B', capacity: 20 },
      ],
      blocks: [
        {
          id: 'pair',
          qubits: [0, 1],
          collapseThreshold: 2,
          options: [
            {
              id: 'a-low',
              processorId: 'A',
              distance: 1,
              qubitFailureUpperBounds: [f(1, 5), f(1, 5)],
              aggregateErrorUpperBound: f(1, 10),
            },
            {
              id: 'a-safe',
              processorId: 'A',
              distance: 2,
              qubitFailureUpperBounds: [f(1, 100), f(1, 100)],
              aggregateErrorUpperBound: f(1, 100),
            },
            {
              id: 'b-safe',
              processorId: 'B',
              distance: 2,
              qubitFailureUpperBounds: [f(1, 100), f(1, 100)],
              aggregateErrorUpperBound: f(1, 100),
            },
          ],
        },
        {
          id: 'single',
          qubits: [2],
          collapseThreshold: 1,
          options: [
            {
              id: 'a-small',
              processorId: 'A',
              distance: 1,
              qubitFailureUpperBounds: [f(1, 100)],
              aggregateErrorUpperBound: f(1, 100),
            },
            {
              id: 'b-big',
              processorId: 'B',
              distance: 2,
              qubitFailureUpperBounds: [f(1, 100)],
              aggregateErrorUpperBound: f(1, 100),
            },
          ],
        },
      ],
      circuitCollapseThreshold: 2,
      circuitRiskBudget: f(1, 20),
      aggregateErrorBudget: f(1, 20),
      maxIntegerBits: 128,
      maxCombinations: 6,
    },
    p = optimizeFiniteRiskAwareBlockAllocation(r);
  assert.equal(p.status, 'certified-optimal-risk-aware-allocation-in-menu');
  assert.equal(p.certificate?.combinationsEvaluated, 6);
  assert.equal(p.certificate?.selected?.physicalQubits, 14);
  assert.deepEqual(p.certificate?.selected?.optionIds, ['a-safe', 'a-small']);
  assert.equal(
    optimizeFiniteRiskAwareBlockAllocation({ ...r, maxCombinations: 5 }).status,
    'allocation-combination-budget-exhausted',
  );
});
