import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeFiniteRiskAwareBlockAllocation } from '../src/research/finite-risk-aware-block-allocation.js';
import { verifyFiniteRiskAwareBlockAllocation } from '../src/research/finite-risk-aware-block-allocation-replay.js';
const f = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
test('independent mixed radix census rejects forged allocation footprint', () => {
  const r = {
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
    p = optimizeFiniteRiskAwareBlockAllocation(r),
    a = verifyFiniteRiskAwareBlockAllocation(r, p, 2, 4);
  assert.equal(a.status, 'verified-exact-risk-aware-block-allocation-menu');
  assert.equal(a.certificate?.selected?.physicalQubits, 12);
  assert.equal(
    verifyFiniteRiskAwareBlockAllocation(r, p, 1, 4).status,
    'allocation-replay-combination-budget-exhausted',
  );
  const bad = structuredClone(p);
  if (!bad.certificate?.selected) throw new Error('missing selected allocation');
  bad.certificate.selected.physicalQubits = 3;
  assert.equal(verifyFiniteRiskAwareBlockAllocation(r, bad, 2, 4).status, 'proof-mismatch');
});
