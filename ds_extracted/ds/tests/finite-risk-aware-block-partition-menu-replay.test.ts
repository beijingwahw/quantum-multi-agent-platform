import { verifyFiniteRiskAwareBlockPartitionMenu } from '../src/research/finite-risk-aware-block-partition-menu-replay.js';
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
test('independent disjoint packing replay verifies complete cover census and rejects omitted cover', () => {
  const r = fixture(),
    p = optimizeFiniteRiskAwareBlockPartitionMenu(r),
    a = verifyFiniteRiskAwareBlockPartitionMenu(r, p, 64);
  assert.equal(a.status, 'verified-exact-risk-aware-block-partition-menu');
  assert.equal(a.certificate?.selected?.physicalQubits, 20);
  assert.equal(
    verifyFiniteRiskAwareBlockPartitionMenu(r, p, 1).status,
    'partition-disjoint-pack-replay-budget-exhausted',
  );
  const bad = structuredClone(p);
  if (!bad.certificate) throw new Error('missing partition menu');
  bad.certificate.rows.pop();
  assert.equal(verifyFiniteRiskAwareBlockPartitionMenu(r, bad, 64).status, 'proof-mismatch');
});
