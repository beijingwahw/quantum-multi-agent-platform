import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileRiskAwareBlockPlacement } from '../src/core/qpu/risk-aware-block-placement.js';
const f = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
test('core risk-aware block placement admission binds certified options and never reserves hardware', () => {
  const allocation = {
      logicalQubits: 2,
      processors: [
        { id: 'A', capacity: 12 },
        { id: 'B', capacity: 12 },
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
              qubitFailureUpperBounds: [f(1, 2), f(1, 2)],
              aggregateErrorUpperBound: f(1, 10),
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
      ],
      circuitCollapseThreshold: 2,
      circuitRiskBudget: f(1, 20),
      aggregateErrorBudget: f(1, 20),
      maxIntegerBits: 128,
      maxCombinations: 2,
    },
    r = { allocation, maxReplayCombinations: 2, maxSubsetsPerOption: 4 },
    p = compileRiskAwareBlockPlacement(r);
  assert.equal(p.status, 'compiled-verified-risk-aware-block-placement');
  assert.deepEqual(p.certificate?.blocks, [
    {
      blockId: 'pair',
      logicalQubitIds: [0, 1],
      optionId: 'b-safe',
      processorId: 'B',
      distance: 2,
      physicalQubits: 12,
      collapseThreshold: 2,
    },
  ]);
  assert.equal(p.certificate?.hardwareReserved, false);
  assert.equal(
    compileRiskAwareBlockPlacement({ ...r, maxReplayCombinations: 1 }).status,
    'risk-aware-placement-independent-replay-withheld',
  );
});
