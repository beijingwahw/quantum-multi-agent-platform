import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeFiniteRiskAwareBlockPartitionMenu,
  type FiniteRiskAwareBlockPartitionMenuRequest,
} from '../src/research/finite-risk-aware-block-partition-menu.js';
const f = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
function fixture(): FiniteRiskAwareBlockPartitionMenuRequest {
  const block = (id: string, qubits: number[], collapseThreshold: number) => ({
    id,
    qubits,
    collapseThreshold,
    options: [
      {
        id: 'code',
        processorId: 'A',
        distance: 2,
        qubitFailureUpperBounds: qubits.map(() => f(1, 100)),
        aggregateErrorUpperBound: f(1, 100),
      },
    ],
  });
  return {
    logicalQubits: 3,
    processors: [{ id: 'A', capacity: 24 }],
    candidateBlocks: [
      block('a', [0], 1),
      block('b', [1], 1),
      block('c', [2], 1),
      block('ab', [0, 1], 2),
    ],
    circuitCollapseThreshold: 2,
    circuitRiskBudget: f(1, 10),
    aggregateErrorBudget: f(1, 10),
    maxIntegerBits: 128,
    maxExactCovers: 2,
    maxCoverBranchVisits: 20,
    maxTotalAllocationCombinations: 2,
    maxSubsetsPerOption: 4,
  };
}
test('exact cover menu proves shared two-qubit block can reduce declared footprint', () => {
  const r = fixture(),
    p = optimizeFiniteRiskAwareBlockPartitionMenu(r);
  assert.equal(p.status, 'certified-optimal-block-partition-in-declared-menu');
  assert.equal(p.certificate?.exactCovers, 2);
  assert.equal(p.certificate?.selected?.physicalQubits, 20);
  assert.deepEqual(p.certificate?.selected?.blockIds, ['ab', 'c']);
  assert.equal(
    optimizeFiniteRiskAwareBlockPartitionMenu({ ...r, maxExactCovers: 1 }).status,
    'partition-cover-search-budget-exhausted',
  );
});
