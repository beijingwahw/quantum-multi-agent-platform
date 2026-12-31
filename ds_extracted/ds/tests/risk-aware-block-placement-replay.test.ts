import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileRiskAwareBlockPlacement } from '../src/core/qpu/risk-aware-block-placement.js';
import { verifyRiskAwareBlockPlacement } from '../src/core/qpu/risk-aware-block-placement-replay.js';
const f = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
test('independent core artifact replay rejects changed physical processor binding', () => {
  const r = {
      allocation: {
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
                id: 'safe',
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
        maxCombinations: 1,
      },
      maxReplayCombinations: 1,
      maxSubsetsPerOption: 4,
    },
    p = compileRiskAwareBlockPlacement(r);
  assert.equal(
    verifyRiskAwareBlockPlacement(r, p).status,
    'verified-risk-aware-block-placement-artifact',
  );
  const bad = structuredClone(p);
  if (!bad.certificate) throw new Error('missing placement');
  bad.certificate.blocks[0]!.processorId = 'A';
  assert.equal(verifyRiskAwareBlockPlacement(r, bad).status, 'proof-mismatch');
});
