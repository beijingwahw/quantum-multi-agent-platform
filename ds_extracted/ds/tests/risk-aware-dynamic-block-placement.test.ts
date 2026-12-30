import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeRiskAwareDynamicBlockPlacement,
  type RiskAwareDynamicBlockPlacementRequest,
} from '../src/core/qpu/risk-aware-dynamic-block-placement.js';
const f = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
function fixture(): RiskAwareDynamicBlockPlacementRequest {
  const placement = (distance: number) => ({
      allocation: {
        logicalQubits: 1,
        processors: [{ id: 'A', capacity: 8 }],
        blocks: [
          {
            id: 'q',
            qubits: [0],
            collapseThreshold: 1,
            options: [
              {
                id: 'code',
                processorId: 'A',
                distance,
                qubitFailureUpperBounds: [f(1, 100)],
                aggregateErrorUpperBound: f(1, 100),
              },
            ],
          },
        ],
        circuitCollapseThreshold: 1,
        circuitRiskBudget: f(1, 20),
        aggregateErrorBudget: f(1, 20),
        maxIntegerBits: 128,
        maxCombinations: 1,
      },
      maxReplayCombinations: 1,
      maxSubsetsPerOption: 2,
    }),
    edge = (
      i: number,
      from: string | null,
      to: string,
      physicalQubits: number,
      durationTicks: number,
    ) => ({
      toWindow: i,
      fromOption: from,
      toOption: to,
      durationTicks,
      processorLoads: [{ processorId: 'A', physicalQubits }],
      qubitFailureUpperBounds: [f(0, 1)],
      aggregateErrorUpperBound: f(0, 1),
    });
  return {
    windows: [
      {
        id: 'w1',
        durationTicks: 1,
        options: [
          { id: 'small', placement: placement(1) },
          { id: 'large', placement: placement(2) },
        ],
      },
      {
        id: 'w2',
        durationTicks: 10,
        options: [
          { id: 'large', placement: placement(2) },
          { id: 'small', placement: placement(1) },
        ],
      },
    ],
    transitions: [
      edge(0, null, 'small', 2, 0),
      edge(0, null, 'large', 8, 0),
      edge(1, 'small', 'small', 2, 100),
      edge(1, 'small', 'large', 8, 1),
      edge(1, 'large', 'small', 8, 1),
      edge(1, 'large', 'large', 8, 0),
    ],
    temporalDependence: 'arbitrary-dependence',
    circuitCollapseThreshold: 1,
    circuitRiskBudget: f(1, 20),
    aggregateErrorBudget: f(1, 20),
    maxIntegerBits: 128,
    maxPathCombinations: 4,
    maxPlacementVerifications: 4,
  };
}
test('dynamic core placement menu minimizes complete occupancy including transitions, not each isolated window', () => {
  const r = fixture(),
    p = optimizeRiskAwareDynamicBlockPlacement(r);
  assert.equal(p.status, 'certified-optimal-dynamic-placement-path-in-menu');
  assert.deepEqual(p.certificate?.selected?.optionIds, ['large', 'small']);
  assert.equal(p.certificate?.selected?.physicalQubitTicks, '36');
  assert.equal(p.certificate?.pathsEvaluated, 4);
  assert.equal(p.certificate?.hardwareReserved, false);
  assert.equal(
    optimizeRiskAwareDynamicBlockPlacement({ ...r, maxPathCombinations: 3 }).status,
    'dynamic-placement-menu-budget-exhausted',
  );
});
