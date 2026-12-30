import { verifyRiskAwarePartitionPlacement } from '../src/core/qpu/risk-aware-partition-placement-replay.js';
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
test('partition placement replay rejects a forged selected logical block identity', () => {
  const r = { menu: fixture(), maxPartialPacks: 64 },
    p = compileRiskAwarePartitionPlacement(r),
    a = verifyRiskAwarePartitionPlacement(r, p);
  assert.equal(a.status, 'verified-risk-aware-partition-placement-artifact');
  assert.equal(a.certificate?.physicalQubits, 20);
  const bad = structuredClone(p);
  if (!bad.certificate) throw new Error('missing placement');
  bad.certificate.selectedBlockIds = ['a', 'b', 'c'];
  assert.equal(verifyRiskAwarePartitionPlacement(r, bad).status, 'proof-mismatch');
});
