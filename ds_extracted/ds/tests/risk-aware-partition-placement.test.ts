import { compileRiskAwarePartitionPlacement } from '../src/core/qpu/risk-aware-partition-placement.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type FiniteRiskAwareBlockPartitionMenuRequest } from '../src/research/finite-risk-aware-block-partition-menu.js';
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
test('core partition placement returns only a complete independently verified exact cover allocation', () => {
  const r = { menu: fixture(), maxPartialPacks: 64 },
    p = compileRiskAwarePartitionPlacement(r);
  assert.equal(p.status, 'compiled-verified-risk-aware-partition-placement');
  assert.equal(p.certificate?.physicalQubits, 20);
  assert.deepEqual(p.certificate?.selectedBlockIds, ['ab', 'c']);
  assert.equal(p.certificate?.placement.certificate?.physicalQubits, 20);
  assert.equal(p.certificate?.hardwareReserved, false);
  assert.equal(
    compileRiskAwarePartitionPlacement({ ...r, maxPartialPacks: 1 }).status,
    'partition-placement-cover-replay-withheld',
  );
});
